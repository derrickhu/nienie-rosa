import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { LAVA_PRESETS, SHAPE_PRESETS, SKIN_PRESETS } from '../src/config/catalog';
import { SurfaceStateMap } from '../src/materials/SurfaceStateMap';
import { SoftBodySquishy, type ActivePoke } from '../src/physics/SoftBodySquishy';
import { LavaOozeSystem } from '../src/physics/LavaOozeSystem';
import type { SkinId } from '../src/types/squishy';

const dt = 1 / 60;
const world = new Matrix4();
const shape = SHAPE_PRESETS[0];
const top = new Vector3(0, shape.halfExtents[1] * 2, 0);
const down = new Vector3(0, -1, 0);

function fixture(skin: SkinId) {
  const body = new SoftBodySquishy(shape, SKIN_PRESETS.find(p => p.id === skin)!);
  const surface = new SurfaceStateMap();
  const press: ActivePoke = { localPoint: top, inwardDir: down, radius: .65, depth: .58, mode: 'hold', holdDuration: 0 };
  const step = () => {
    press.holdDuration += dt;
    return body.step(dt, press, surface, world);
  };
  const rest = (frames: number) => {
    for (let f = 0; f < frames; f++) body.step(dt, null, surface, world);
  };
  const dispose = () => {
    body.coreGeometry.dispose();
    body.shellGeometry.dispose();
    surface.dispose();
  };
  return { body, surface, press, step, rest, dispose };
}

describe('按压、回弹和流心', () => {
  it('同样的偏压，八秒后只有可塑胶保留边缘形变，复原也会清除轮廓记忆', () => {
    const edges = SKIN_PRESETS.map(skin => {
      const { body, press, step, rest, dispose } = fixture(skin.id);
      const pos = body.coreGeometry.attributes.position;
      const corner = body.findClosestVertex(new Vector3(-.45, .55, .56));
      const base = new Vector3().fromBufferAttribute(pos, corner);
      press.localPoint = new Vector3(-.38, .70, .35);
      for (let i = 0; i < 60; i++) step();
      rest(480);
      const d = Math.hypot(pos.getX(corner) - base.x, pos.getZ(corner) - base.z);
      body.resetDeformation();
      expect(new Vector3().fromBufferAttribute(pos, corner).distanceTo(base)).toBeLessThan(.001);
      dispose();
      return [skin.id, d] as const;
    });
    const result = Object.fromEntries(edges);
    expect(result.cream_mud).toBeGreaterThan(.075);
    expect(result.cream_mud).toBeGreaterThan(result.slow_butter);
    expect(result.slow_butter).toBeGreaterThan(.035);
    for (const id of ['water_jelly', 'glitter_slime', 'fluffy_mochi']) {
      expect(result[id]).toBeLessThan(.015);
    }
  });

  it('双指捏合与分开留下不同形状，短戳、制作和未裂开的硬壳不定形', () => {
    const { body, press, step, rest, surface, dispose } = fixture('cream_mud');
    const x = () => {
      rest(480);
      return body.coreGeometry.attributes.position.getX(body.findClosestVertex(new Vector3(.96, .35, 0)));
    };
    const initial = x();
    press.mode = 'tap';
    for (let i = 0; i < 6; i++) step();
    expect(x()).toBeCloseTo(initial, 2);
    press.mode = 'hold';
    for (let i = 0; i < 50; i++) body.step(dt, press, surface, world, false);
    expect(x()).toBeCloseTo(initial, 2);
    surface.fillCoatedAndDried(1, 1);
    press.holdDuration = 0;
    for (let i = 0; i < 7; i++) step();
    expect(x()).toBeCloseTo(initial, 2);
    surface.reset();
    press.mode = 'pair';
    press.localPoint = new Vector3(-.45, .7, 0);
    press.pair = { other: new Vector3(.45, .7, 0), amount: -.5 };
    for (let i = 0; i < 60; i++) step();
    expect(x()).toBeLessThan(initial - .16);
    press.pair.amount = .5;
    for (let i = 0; i < 60; i++) step();
    expect(x()).toBeGreaterThan(initial + .12);
    dispose();
  });

  it('内馅跟随变薄的局部截面，复原后恢复大小', () => {
    const { body, step, dispose } = fixture('cream_mud');
    const point = new Vector3(.04, .28, 0);
    const { topVert, bottomVert } = body.bindInterior(point);
    const pos = body.coreGeometry.attributes.position;
    const out = new Vector3();
    for (let i = 0; i < 50; i++) step();
    const scale = body.sampleInterior(topVert, bottomVert, point, out);
    expect(scale).toBeLessThan(.7);
    expect(out.y + .13 * scale).toBeLessThan(pos.getY(topVert));
    expect(out.y - .13 * scale).toBeGreaterThan(pos.getY(bottomVert));
    body.resetDeformation();
    expect(body.sampleInterior(topVert, bottomVert, point, out)).toBeGreaterThan(.95);
    dispose();
  });

  it('只揭第二层，原蜡的干燥、裂纹与底胶纹理保持不变', () => {
    const s = new SurfaceStateMap();
    s.fillSwirlPreset(.6);
    s.fillCoatedAndDried(1, 1);
    s.applyCrackStress(new Vector3(0, 1, 0), .90, .65, 1);
    const primary = s.data.slice();
    const pigment = s.layer2Data.slice();
    const crack = s.averageCrack;
    s.beginSecondCoat();
    s.applyDipLayer2(1, .9, .5);
    expect(s.averageCoat2).toBeGreaterThan(.5);
    expect(s.averageDryness).toBeLessThan(1);
    s.removeSecondCoat();
    expect(s.data.every((v, i) => v === primary[i])).toBe(true);
    expect(s.layer2Data.every((v, i) => v === pigment[i])).toBe(true);
    expect(s.averageCrack).toBe(crack);
    expect(s.averageDryness).toBe(1);
    expect(s.averageCoat2).toBe(0);
    expect(s.averageFlock).toBe(0);
    s.clearWaxCoats();
    expect(s.averageCoat).toBe(0);
    expect(s.averageSwirl).toBeGreaterThan(0);
    s.dispose();
  });

  it('同一次按压能从整体轮廓区分软硬，也能从松手后的指印区分回弹', () => {
    function sample(id: SkinId) {
      const { body, step, rest, dispose } = fixture(id);
      for (let i = 0; i < 7; i++) step();
      const early = step().compression;
      for (let i = 8; i < 60; i++) step();
      const height = body.peakHeight;
      rest(72);
      const imprint = top.y - body.sampleDeformationAtRest(top, new Vector3()).y;
      dispose();
      return { early, height, imprint };
    }
    const firm = sample('glitter_slime');
    const jelly = sample('water_jelly');
    const cream = sample('cream_mud');
    const butter = sample('slow_butter');
    expect(jelly.early).toBeGreaterThan(firm.early + .07);
    expect(cream.height).toBeLessThan(firm.height - .14);
    expect(butter.imprint).toBeGreaterThan(jelly.imprint + .1);
  });

  it('停留不产生破口，破壳后才有出浆，松手后的凹陷可复原且保留双层蜡', () => {
    const { body, surface, press, step, rest, dispose } = fixture('water_jelly');
    const lava = new LavaOozeSystem();
    const normal = down.clone().negate();
    const point = new Vector3();
    const start = body.peakHeight;
    surface.fillDoubleCoatAndDried(.98, .96, .96);
    const layer = surface.averageCoat2;
    lava.configure(LAVA_PRESETS[2], 1);
    press.depth = 0;
    for (let f = 0; f < 40; f++) expect(step().compression).toBe(0);
    expect(surface.averageCrack).toBe(0);
    press.depth = .58;
    press.holdDuration = 0;
    let crack = -1;
    let first = -1;
    for (let f = 0; f < 60; f++) {
      const fb = step();
      if (fb.shellBreakthrough) {
        expect(fb.compression).toBeGreaterThan(.09);
        expect(fb.open).toBe(false);
        crack = f;
      }
      if (!fb.open) continue;
      body.sampleDeformationAtRest(top, point);
      const loss = lava.squeeze(dt, fb.compression, point, normal, shape.halfExtents);
      if (loss && first < 0) first = f;
      body.drainAt(top, loss);
      lava.step(dt, shape.halfExtents);
    }
    expect(crack).toBeGreaterThanOrEqual(0);
    expect(first).toBeGreaterThan(crack);
    expect(lava.lavaRemaining).toBeLessThan(1);
    lava.release();
    rest(240);
    expect(body.sampleDeformationAtRest(top, point).y).toBeLessThan(top.y - .16);
    body.resetDeformation();
    surface.repairCracks();
    expect(surface.averageCoat2).toBeCloseTo(layer);
    expect(surface.averageCrack).toBe(0);
    expect(body.peakHeight).toBeCloseTo(start);
    lava.dispose();
    dispose();
  });

  it('浅按和分段短按均不漏馅，挤空后不会再次出浆', () => {
    const lava = new LavaOozeSystem();
    lava.configure(LAVA_PRESETS[0], .45);
    const press = (compression: number) => lava.squeeze(dt, compression, top, down, shape.halfExtents);
    for (let i = 0; i < 60; i++) expect(press(.15)).toBe(0);
    for (let i = 0; i < 6; i++) {
      expect(press(.6) + press(.6)).toBe(0);
      lava.release();
    }
    let sum = 0;
    for (let i = 0; i < 200; i++) sum += press(.85);
    expect(sum).toBeCloseTo(.45);
    expect(lava.lavaRemaining).toBe(0);
    expect(press(.85)).toBe(0);
    lava.configure(LAVA_PRESETS[0], .45);
    expect(lava.drops).toHaveLength(0);
    expect(lava.group.children.some(x => x.visible)).toBe(false);
    lava.dispose();
  });
});
