import * as THREE from 'three';
import type { SoftBodySquishy } from '../physics/SoftBodySquishy';

export interface DrizzleStroke {
  restPoints: THREE.Vector3[];
  boundVerts: number[];
  mesh: THREE.Mesh;
  radius: number;
  detached: boolean;
}

/**
 * Real-time 3D extruded glossy chocolate / berry sauce drizzle builder.
 * Every stroke stores rest-space anchors on the squishy surface so it bends smoothly
 * during Play squishing, and snaps off onto the studio tabletop when heavily cracked!
 */
export class DrizzleManager {
  public readonly group = new THREE.Group();
  public strokes: DrizzleStroke[] = [];

  private activeStroke: DrizzleStroke | null = null;
  private readonly materials = new Map<string, THREE.MeshPhysicalMaterial>();
  private sauceColor = '#32170f';
  private readonly tmpDeformed = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();

  private materialForStroke(): THREE.MeshPhysicalMaterial {
    const existing = this.materials.get(this.sauceColor);
    if (existing) return existing;
    // Authentic rich melted dark Belgian chocolate ganache (satin-gloss, never chrome-foil!)
    const material = new THREE.MeshPhysicalMaterial({
      color: this.sauceColor,
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.58,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.68,
    });
    this.materials.set(this.sauceColor, material);
    return material;
  }

  public setSauceColor(hex: string): void {
    this.sauceColor = hex;
  }

  public beginStroke(restPoint: THREE.Vector3, squishy: SoftBodySquishy): void {
    const pts = [restPoint.clone()];
    const verts = [squishy.findClosestVertex(restPoint)];
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.materialForStroke());
    this.group.add(mesh);
    this.activeStroke = {
      restPoints: pts,
      boundVerts: verts,
      mesh,
      radius: 0.024,
      detached: false,
    };
    this.strokes.push(this.activeStroke);
    this.rebuildStrokeGeometry(this.activeStroke, squishy);
  }

  public extendStroke(restPoint: THREE.Vector3, squishy: SoftBodySquishy): boolean {
    if (!this.activeStroke) return false;
    const pts = this.activeStroke.restPoints;
    const last = pts[pts.length - 1];
    if (last.distanceTo(restPoint) < 0.045) return false;
    pts.push(restPoint.clone());
    this.activeStroke.boundVerts.push(squishy.findClosestVertex(restPoint));
    this.rebuildStrokeGeometry(this.activeStroke, squishy);
    return true;
  }

  public endStroke(): void {
    if (this.activeStroke && this.activeStroke.restPoints.length < 2) {
      const p = this.activeStroke.restPoints[0];
      this.activeStroke.restPoints.push(p.clone().add(new THREE.Vector3(0.015, 0.005, 0.01)));
      this.activeStroke.boundVerts.push(this.activeStroke.boundVerts[0]);
    }
    this.activeStroke = null;
  }

  /** Re-project attached sauce ribbons onto deformed squishy surface in O(1) per control point! */
  public syncWithSoftBody(
    squishy: SoftBodySquishy,
    isDeforming: boolean,
    onDetachCurl?: (worldPos: THREE.Vector3, mesh: THREE.Mesh) => void,
    parentMatrixWorld?: THREE.Matrix4,
  ): void {
    if (!isDeforming) return;
    for (const stroke of this.strokes) {
      if (stroke.detached || stroke.restPoints.length < 2) continue;

      let maxStrain = 0;
      for (let i = 0; i < stroke.boundVerts.length; i += 2) {
        const s = squishy.sampleStrainByVertex(stroke.boundVerts[i]);
        if (s > maxStrain) maxStrain = s;
      }

      if (maxStrain > 0.72 && onDetachCurl && parentMatrixWorld) {
        stroke.detached = true;
        const midIdx = Math.floor(stroke.restPoints.length / 2);
        const mid = stroke.restPoints[midIdx];
        const pos = squishy.sampleDeformationByVertex(stroke.boundVerts[midIdx], mid, new THREE.Vector3());
        const worldPos = pos.clone().applyMatrix4(parentMatrixWorld);
        stroke.mesh.geometry.translate(-pos.x, -pos.y, -pos.z);
        this.group.remove(stroke.mesh);
        onDetachCurl(worldPos, stroke.mesh);
        continue;
      }

      this.rebuildStrokeGeometry(stroke, squishy);
    }
  }

  private rebuildStrokeGeometry(stroke: DrizzleStroke, squishy: SoftBodySquishy): void {
    const livePts: THREE.Vector3[] = [];
    for (let i = 0; i < stroke.restPoints.length; i++) {
      const rp = stroke.restPoints[i];
      const vIdx = stroke.boundVerts[i];
      const dp = squishy.sampleDeformationByVertex(vIdx, rp, this.tmpDeformed).clone();
      const n = squishy.sampleNormalByVertex(vIdx, this.tmpNormal);
      dp.addScaledVector(n, 0.022);
      livePts.push(dp);
    }
    if (livePts.length < 2) return;

    const curve = new THREE.CatmullRomCurve3(livePts, false, 'centripetal', 0.5);
    const segs = Math.min(54, Math.max(14, livePts.length * 3));
    const nextGeo = new THREE.TubeGeometry(curve, segs, stroke.radius, 8, false);
    stroke.mesh.geometry.dispose();
    stroke.mesh.geometry = nextGeo;
  }

  public reattach(squishy: SoftBodySquishy): void {
    for (const stroke of this.strokes) {
      stroke.detached = false;
      stroke.mesh.position.set(0, 0, 0);
      stroke.mesh.quaternion.identity();
      this.group.add(stroke.mesh);
      this.rebuildStrokeGeometry(stroke, squishy);
    }
  }

  public clear(): void {
    for (const s of this.strokes) {
      this.group.remove(s.mesh);
      s.mesh.geometry.dispose();
    }
    this.strokes = [];
    this.activeStroke = null;
  }

  public dispose(): void {
    this.clear();
    this.materials.forEach(mat => mat.dispose());
    this.materials.clear();
  }
}
