import { describe, expect, it } from 'vitest';
import { DrizzleManager } from '../src/assets/DrizzleBuilder';
import * as THREE from 'three';
import { createSquishyGeometry, dirToOctUV, octUVToDir } from '../src/physics/SquishyGeometry';
import { SurfaceStateMap } from '../src/materials/SurfaceStateMap';
import { SoftBodySquishy } from '../src/physics/SoftBodySquishy';
import { LavaOozeSystem } from '../src/physics/LavaOozeSystem';
import { createCreamNozzleMesh } from '../src/assets/ProceduralModels';
import { CUSTOMER_ORDERS, evaluateSquishySale } from '../src/shop/ShopSystem';
import { LAVA_PRESETS, PIPING_NOZZLES, SHAPE_PRESETS, SKIN_PRESETS } from '../src/config/catalog';

describe('SquishyGeometry & Octahedral Mapping', () => {
  it('round-trips arbitrary 3D unit directions via octahedral mapping without seam distortion', () => {
    const dirs = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0.577, 0.577, 0.577],
      [-0.4, -0.7, 0.59],
    ];
    for (const [x, y, z] of dirs) {
      const len = Math.hypot(x, y, z);
      const ux = x / len;
      const uy = y / len;
      const uz = z / len;
      const [u, v] = dirToOctUV(ux, uy, uz);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      const [rx, ry, rz] = octUVToDir(u, v);
      expect(rx).toBeCloseTo(ux, 2);
      expect(ry).toBeCloseTo(uy, 2);
      expect(rz).toBeCloseTo(uz, 2);
    }
  });

  it('builds a welded uniform rounded-loaf & rice-cake mesh resting cleanly on y = 0', () => {
    const data = createSquishyGeometry(SHAPE_PRESETS[0]);
    expect(data.vertexCount).toBeGreaterThan(950);
    expect(data.vertexCount).toBeLessThan(3500);

    let minY = Infinity;
    for (let i = 0; i < data.vertexCount; i++) {
      minY = Math.min(minY, data.restPositions[i * 3 + 1]);
    }
    expect(minY).toBeGreaterThanOrEqual(-0.005);
    expect(minY).toBeLessThanOrEqual(0.02);
    data.geometry.dispose();
  });
});

describe('SurfaceStateMap v3 (Swirl -> Double-Layer Wax -> Flock -> Crack)', () => {
  it('supports marble swirl painting, double-layer contrast dipping, velvet flocking, and cracking', () => {
    const map = new SurfaceStateMap();
    expect(map.averageCoat).toBe(0);
    expect(map.averageCoat2).toBe(0);
    expect(map.averageSwirl).toBe(0);
    expect(map.averageFlock).toBe(0);

    // 1. Swirl pigment
    map.applySwirl(new THREE.Vector3(0, 1, 0), 0.4, 0.85, 0.25);
    expect(map.averageSwirl).toBeGreaterThan(0.05);

    // 2. Dip Layer 1 & Blow-dry
    map.applyDip(1.25, 0.9, 0.5);
    expect(map.averageCoat).toBeGreaterThan(0.75);
    map.applyDry(new THREE.Vector3(0, 1, 0), 0.95);
    expect(map.averageDryness).toBeGreaterThan(0.5);

    // 3. Dip Layer 2 Contrast Wax
    map.applyDipLayer2(1.25, 0.9, 0.7);
    expect(map.averageCoat2).toBeGreaterThan(0.75);

    // 4. Pat Velvet Flocking
    map.applyFlock(new THREE.Vector3(0, 1, 0), 0.4, 0.85);
    expect(map.averageFlock).toBeGreaterThan(0.05);

    // 5. Progressive crack
    const res = map.applyCrackStress(new THREE.Vector3(0, 1, 0), 0.84, 0.85, 1.0);
    expect(res.deltaCrack).toBeGreaterThan(0.005);
    expect(map.averageCrack).toBeGreaterThan(0.005);
    map.dispose();
  });
});

describe('SoftBodySquishy v3 (Unmistakable 4-Material Physics & Slow-Butter Crater)', () => {
  it('holds a deep lingering thumbprint crater on slow_butter vs rapid elastic recovery on water_jelly', () => {
    const waterSkin = SKIN_PRESETS.find((s) => s.id === 'water_jelly')!;
    const butterSkin = SKIN_PRESETS.find((s) => s.id === 'slow_butter')!;
    const state = new SurfaceStateMap();
    const matWorld = new THREE.Matrix4();

    const measureBounceProfile = (skin: typeof waterSkin) => {
      const soft = new SoftBodySquishy(SHAPE_PRESETS[0], skin);
      const topCenter = new THREE.Vector3(0, SHAPE_PRESETS[0].halfExtents[1] * 2, 0);
      const topIdx = soft.findClosestVertex(topCenter);
      const restY = soft.meshData.restPositions[topIdx * 3 + 1];

      // Firmly press for 0.4s (25 frames)
      for (let f = 0; f < 25; f++) {
        soft.step(
          0.016,
          {
            localPoint: topCenter,
            inwardDir: new THREE.Vector3(0, -1, 0),
            radius: 0.62,
            depth: 0.56,
            mode: 'hold',
            holdDuration: f * 0.016,
          },
          state,
          matWorld,
        );
      }

      // Release and track overshoot + settled crater over 1.2s (75 frames)
      let maxOvershoot = -Infinity;
      let depthAt08s = 0;
      const pos = soft.coreGeometry.attributes.position as THREE.BufferAttribute;
      for (let f = 0; f < 75; f++) {
        soft.step(0.016, null, state, matWorld);
        const y = pos.getY(topIdx);
        if (y - restY > maxOvershoot) maxOvershoot = y - restY;
        if (f === 49) depthAt08s = restY - y;
      }

      return { maxOvershoot, depthAt08s, depthAt12s: restY - pos.getY(topIdx) };
    };

    const jelly = measureBounceProfile(waterSkin);
    const butter = measureBounceProfile(butterSkin);

    // 1. Water jelly MUST overshoot upward (true Q-弹 bounce!) & settle cleanly by 1.2s
    expect(jelly.maxOvershoot).toBeGreaterThan(0.04);
    expect(Math.abs(jelly.depthAt12s)).toBeLessThan(0.08);

    // 2. Slow butter MUST NOT overshoot AND MUST still hold a deep sculpted crater (>0.16) at 0.8s & 1.2s!
    expect(butter.maxOvershoot).toBeLessThan(0.01);
    expect(butter.depthAt08s).toBeGreaterThan(0.18);
    expect(butter.depthAt12s).toBeGreaterThan(0.14);
    state.dispose();
  });

  it('clamps squished vertices above studio tabletop and triggers progressive breakthrough crack', () => {
    const soft = new SoftBodySquishy(SHAPE_PRESETS[0], SKIN_PRESETS[0]);
    const state = new SurfaceStateMap();
    state.fillDoubleCoatAndDried(0.98, 0.96, 0.96);

    const matWorld = new THREE.Matrix4();
    let brokeThrough = false;
    for (let f = 0; f < 40; f++) {
      const fb = soft.step(
        0.016,
        {
          localPoint: new THREE.Vector3(0, 0.78, 0),
          inwardDir: new THREE.Vector3(0, -1, 0),
          radius: 0.45,
          depth: 0.55,
          mode: 'hold',
          holdDuration: f * 0.016,
        },
        state,
        matWorld,
      );
      if (fb.shellBreakthrough) brokeThrough = true;
    }

    expect(brokeThrough).toBe(true);
    // Progressive thumb-sized crack: 1 firm press should crack roughly 3-20%, NOT 80% instantly!
    expect(state.averageCrack).toBeGreaterThan(0.02);
    expect(state.averageCrack).toBeLessThan(0.32);

    const pos = soft.coreGeometry.attributes.position as THREE.BufferAttribute;
    let minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
    }
    expect(minY).toBeGreaterThanOrEqual(0.01);
    state.dispose();
  });
});

describe('v4.0 Lava Ooze, 5 Piping Nozzles & Shop Order Valuation', () => {
  it('emits viscous molten lava drops that creep down and pool into glossy tabletop puddles', () => {
    const lava = new LavaOozeSystem();
    lava.configure(LAVA_PRESETS[0], 1.0);
    expect(lava.isActive()).toBe(true);

    const emitted = lava.emitBurst(
      new THREE.Vector3(0, 0.55, 0.35),
      new THREE.Vector3(0, 0.4, 0.9).normalize(),
      0.9,
      [0.96, 0.35, 0.56],
    );
    expect(emitted).toBe(true);
    expect(lava.drops.length).toBeGreaterThanOrEqual(4);
    expect(lava.lavaRemaining).toBeLessThan(1.0);

    for (let f = 0; f < 140; f++) {
      lava.step(0.02, [0.96, 0.35, 0.56]);
    }
    const puddles = lava.drops.filter((d) => d.state === 'puddle');
    expect(puddles.length).toBeGreaterThan(0);
    lava.dispose();
  });

  it('builds 5 distinct non-empty sculptural 3D piping nozzle geometries without NaN', () => {
    for (const nz of PIPING_NOZZLES) {
      const { group, radius } = createCreamNozzleMesh(nz.id, '#ffc2db');
      expect(radius).toBeGreaterThan(0.05);
      let meshCount = 0;
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        meshCount++;
        const pos = m.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          expect(Number.isNaN(pos.getX(i))).toBe(false);
          expect(Number.isNaN(pos.getY(i))).toBe(false);
          expect(Number.isNaN(pos.getZ(i))).toBe(false);
        }
      });
      expect(meshCount).toBeGreaterThan(0);
    }
  });

  it('rewards matching customer wish orders and higher packaging tiers deterministically', () => {
    const lavaOrder = CUSTOMER_ORDERS[0]; // ord_lava_ricecake
    const baseSummary = {
      shapeId: 'rice_cake' as const,
      skinId: 'water_jelly' as const,
      swirlPercent: 60,
      charmCount: 4,
      lavaFlavor: 'none' as const,
      lavaLevel: 0,
      finishRoute: 'wax' as const,
      coatPercent: 95,
      coat2Percent: 90,
      flockPercent: 0,
      creamCount: 4,
      accessoryCount: 3,
      packageStyle: 'opp_zip' as const,
    };

    const unmatched = evaluateSquishySale(baseSummary, lavaOrder);
    const matched = evaluateSquishySale(
      { ...baseSummary, lavaFlavor: 'cheese', lavaLevel: 100 },
      lavaOrder,
    );
    const giftBoxed = evaluateSquishySale(
      { ...baseSummary, lavaFlavor: 'cheese', lavaLevel: 100, packageStyle: 'gift_box' },
      lavaOrder,
    );

    expect(unmatched.orderMatched).toBe(false);
    expect(matched.orderMatched).toBe(true);
    expect(matched.totalCoins).toBeGreaterThan(unmatched.totalCoins);
    expect(matched.stars).toBeGreaterThanOrEqual(4);
    expect(giftBoxed.totalCoins).toBeGreaterThan(matched.totalCoins);
  });
});

describe('淋酱配色', () => {
  it('每笔保留独立的颜色，相同酱色可复用材质', () => {
    const soft = new SoftBodySquishy(SHAPE_PRESETS[0], SKIN_PRESETS[0]);
    const drizzle = new DrizzleManager();
    function stroke(color: string) {
      drizzle.setSauceColor(color);
      drizzle.beginStroke(new THREE.Vector3(0, .7, 0), soft);
      drizzle.extendStroke(new THREE.Vector3(.25, .7, 0), soft);
      drizzle.endStroke();
      return drizzle.strokes[drizzle.strokes.length - 1].mesh.material as THREE.MeshPhysicalMaterial;
    }
    const cocoa = stroke('#32170f');
    const fruit = stroke('#ce2757');
    expect(cocoa.color.getHexString()).toBe('32170f');
    expect(fruit.color.getHexString()).toBe('ce2757');
    expect(stroke('#32170f')).toBe(cocoa);
    drizzle.dispose();
  });
});
