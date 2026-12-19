import * as THREE from 'three';

const SEGMENTS = 18;
const SIDES = 14;

/** One reusable strand. Its root follows the dent, its tip falls over the rim. */
export class FillingStrand {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly points = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * SIDES * 3), 3);
  public readonly mesh: THREE.Mesh;
  private readonly root = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private age = 0;
  private tail = 0;
  private width = 0;

  constructor(material: THREE.Material) {
    const indices: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      for (let j = 0; j < SIDES; j++) {
        const a = i * SIDES + j;
        const b = i * SIDES + (j + 1) % SIDES;
        indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
    }
    this.points.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.points);
    this.geometry.setIndex(indices);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  public feed(point: THREE.Vector3, normal: THREE.Vector3, pressure: number): void {
    if (!this.mesh.visible || this.tail > 0) {
      this.age = this.tail = 0;
      this.direction.set(point.x + normal.x * .35, 0, point.z + normal.z * .35);
      if (this.direction.lengthSq() < .04) this.direction.set(0, 0, 1);
      this.direction.normalize();
    }
    this.mesh.visible = true;
    this.root.copy(point);
    this.width = .046 + .053 * pressure;
  }

  public step(dt: number, feeding: boolean, viscosity: number, [hx, hy, hz]: [number, number, number]): void {
    if (!this.mesh.visible) return;
    const speed = 1.5 - viscosity;
    this.age += dt * speed;
    if (!feeding) this.tail += dt / (.14 + .32 * viscosity);
    if (this.tail >= 1) {
      this.mesh.visible = false;
      return;
    }
    const { x, y, z } = this.root;
    const { x: ux, z: uz } = this.direction;
    // Project along the horizontal flow direction to the nearest outer wall.
    const rim = Math.min((hx - Math.sign(ux) * x) / Math.max(.001, Math.abs(ux)),
      (hz - Math.sign(uz) * z) / Math.max(.001, Math.abs(uz)));
    const reach = Math.max(.16, rim + .18);
    const lip = Math.min(.29, reach * .41, Math.max(.06, hy * 1.48 - y));
    const length = Math.min(1, .08 + this.age * 3.9);
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = i / SEGMENTS;
      const t = length * (this.tail + s * (1 - this.tail));
      const r = reach * (2 * t - t * t);
      const h = y + 4 * lip * t * (1 - t) - (y - .025) * t * t;
      const dr = 2 * reach * (1 - t);
      const dh = 4 * lip * (1 - 2 * t) - 2 * (y - .025) * t;
      const inv = 1 / Math.max(.001, Math.hypot(dr, dh));
      const bead = .36 * Math.exp(-((s - .9) ** 2) * 80);
      const radius = (i === SEGMENTS ? .001 : this.width) * (1 - this.tail) *
        (1 - .42 * s + bead + .075 * Math.cos(16 * t - this.age * 21));
      for (let j = 0; j < SIDES; j++) {
        const angle = j / SIDES * Math.PI * 2;
        const across = radius * Math.cos(angle) * (1.85 - .62 * s + .22 * Math.sin(9 * t - 12 * this.age));
        const up = radius * Math.sin(angle) * inv;
        this.points.setXYZ(i * SIDES + j, x + ux * (r - dh * up) + uz * across,
          Math.max(.012, h + dr * up), z + uz * (r - dh * up) - ux * across);
      }
    }
    this.points.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}
