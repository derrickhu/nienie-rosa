import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createSiliconeMoldProp, createPourCupProp } from '../src/assets/ProceduralModels';
import { SHAPE_PRESETS, SKIN_PRESETS } from '../src/config/catalog';
import { SurfaceStateMap } from '../src/materials/SurfaceStateMap';
import { SoftBodySquishy } from '../src/physics/SoftBodySquishy';
import { getViewportMetrics, refractionSize, workshopPixelRatio } from '../src/platform/wxRuntime';
import { setupStudioEnvironment } from '../src/scene/StudioEnvironment';

describe('微信画质与显存预算', () => {
  it('高分屏提高清晰度，低密度屏不放大，内存告警后退回两倍', () => {
    expect(workshopPixelRatio(390, 844, 3)).toBe(2.5);
    expect(workshopPixelRatio(375, 667, 2)).toBe(2);
    expect(workshopPixelRatio(375, 667, 1)).toBe(1);
    expect(workshopPixelRatio(390, 844, 3, true)).toBe(2);
    expect(refractionSize(390, 844, 2.5)).toEqual([585, 1266]);
  });

  it('平板和超长屏的主画布和折射纹理独立限幅', () => {
    for (const [w, h] of [[430, 932], [1024, 1366], [360, 1160], [1366, 1024]]) {
      const ratio = workshopPixelRatio(w, h, 4);
      expect(Math.floor(w * ratio) * Math.floor(h * ratio)).toBeLessThanOrEqual(2_100_000);
      expect(Math.max(w, h) * ratio).toBeLessThanOrEqual(2304);
      const [rw, rh] = refractionSize(w, h, ratio);
      expect(rw * rh).toBeLessThanOrEqual(762_000);
    }
  });

  it('低性能机保留逻辑触控尺寸和安全区', () => {
    vi.stubGlobal('wx', {
      createCanvas: vi.fn(), getDeviceInfo: () => ({ benchmarkLevel: 6 }),
      getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3, safeArea: { top: 47, bottom: 810 } }),
    });
    try {
      expect(getViewportMetrics()).toMatchObject({ width: 390, height: 844, dpr: 2, safeBottom: 34 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('装饰区收起摆件和对应阴影，释放灯光与几何体', () => {
    const scene = new THREE.Scene();
    const renderer = { shadowMap: {} } as THREE.WebGLRenderer;
    const rig = setupStudioEnvironment(renderer, scene);
    const casters = scene.children.filter(c => c.castShadow) as THREE.DirectionalLight[];
    expect(casters).toHaveLength(1);
    expect(renderer.shadowMap.autoUpdate).toBe(false);
    const release = vi.spyOn(casters[0].shadow, 'dispose');
    const props = scene.children.find(c => c instanceof THREE.Mesh && c.material.vertexColors) as THREE.Mesh;
    const dispose = vi.spyOn(props.geometry, 'dispose');
    const floor = scene.children.find(c => c instanceof THREE.Mesh && c.material.isShaderMaterial) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    for (const show of [false, true]) {
      rig.setPropsVisible(show);
      expect(props.visible).toBe(show);
      expect(floor.material.uniforms.uShowProps.value).toBe(show);
    }
    rig.dispose();
    expect(scene.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });
});

describe('Studio geometry', () => {
  it('fits each cake and releases the previous mould geometry when switching shapes', () => {
    const mold = createSiliconeMoldProp(SHAPE_PRESETS[0].halfExtents);
    const root = mold.group.children[0];
    for (const shape of SHAPE_PRESETS) {
      const old = root.children.map(part => vi.spyOn((part as THREE.Mesh).geometry, 'dispose'));
      mold.fitShape(shape.halfExtents);
      old.forEach(dispose => expect(dispose).toHaveBeenCalledOnce());
      expect(root.children).toHaveLength(3);
      const [x,y,z] = shape.halfExtents;
      const box = new THREE.Box3().setFromObject(mold.group);
      expect(box.containsPoint(new THREE.Vector3(x, 2*y, z))).toBe(true);
      expect(box.min.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('lands the moving pour stream on the liquid surface', () => {
    const cup = createPourCupProp();
    cup.group.position.y = 1.5;
    const stream = cup.group.children.find(c => c instanceof THREE.Mesh && c.geometry instanceof THREE.CylinderGeometry)!;
    for (const y of [0.25, 0.46, 0.70, 1.2]) {
      cup.setPouring(true, 0.2, '#58baff', y);
      cup.group.updateMatrixWorld(true);
      expect(new THREE.Box3().setFromObject(stream).min.y).toBeCloseTo(y, 4);
    }
  });

  it('keeps a centre press local without losing the indentation', () => {
    const surface = new SurfaceStateMap();
    const body = new SoftBodySquishy(SHAPE_PRESETS[0], SKIN_PRESETS[0]);
    const [hx,hy] = body.meshData.halfExtents;
    const localPoint = new THREE.Vector3(0, 2*hy, 0);
    const i = body.findClosestVertex(localPoint);
    const matrix = new THREE.Matrix4();
    const inwardDir = new THREE.Vector3(0,-1,0);
    for (let frame=0; frame<30; frame++) {
      const holdDuration = (frame+1)/60;
      const pressure = 1 - Math.exp(-holdDuration * 7);
      body.step(1/60, { localPoint, inwardDir, mode: 'hold', holdDuration,
        radius: 0.46 + pressure * 0.22, depth: 0.29 + pressure * 0.33 }, surface, matrix);
      body.coreGeometry.computeBoundingBox();
      expect(body.coreGeometry.boundingBox!.max.x).toBeLessThan(hx * 1.30);
    }
    expect(body.coreGeometry.attributes.position.getY(i)).toBeLessThan(2*hy-0.25);
    surface.dispose();
  });
});
