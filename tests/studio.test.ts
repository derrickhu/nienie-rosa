import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createSiliconeMoldProp, createPourCupProp } from '../src/assets/ProceduralModels';
import { SHAPE_PRESETS, SKIN_PRESETS } from '../src/config/catalog';
import { SurfaceStateMap } from '../src/materials/SurfaceStateMap';
import { SoftBodySquishy } from '../src/physics/SoftBodySquishy';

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
