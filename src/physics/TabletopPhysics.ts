import * as THREE from 'three';

export interface FallingBody {
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  radius: number;
  bounces: number;
  sleeping: boolean;
  kind: 'shard' | 'berry' | 'sprinkle' | 'curl';
}

export type TabletopBounceCallback = (impactSpeed: number, worldX: number, kind: FallingBody['kind']) => void;

/**
 * Lightweight, zero-jitter deterministic tabletop rigid-body physics for:
 * - Curved double-sided 3D crispy shell shards bursting from fracture points
 * - Detached strawberries, cherries, raspberries, cream tufts, sprinkles & chocolate curls
 * Bounces softly on the white studio tabletop (y = 0) and settles around the squishy base!
 */
export class TabletopPhysics {
  public readonly group = new THREE.Group();
  public bodies: FallingBody[] = [];

  private readonly maxShards = 130;
  private shardCount = 0;
  private readonly shardGeos: THREE.BufferGeometry[] = [];
  private outerShardMat: THREE.MeshStandardMaterial;
  private outerShard2Mat: THREE.MeshStandardMaterial;
  private innerShardMat: THREE.MeshStandardMaterial;

  constructor(outerColor: string, innerColor: string) {
    // Luminous pastel studio-bounce emissive guarantees crisp pink & snow-white shards (never gray on iOS!)
    this.outerShardMat = new THREE.MeshStandardMaterial({
      color: outerColor,
      emissive: new THREE.Color(outerColor),
      emissiveIntensity: 0.26,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.FrontSide,
    });
    this.outerShard2Mat = new THREE.MeshStandardMaterial({
      color: outerColor,
      emissive: new THREE.Color(outerColor),
      emissiveIntensity: 0.26,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.FrontSide,
    });
    this.innerShardMat = new THREE.MeshStandardMaterial({
      color: innerColor,
      emissive: new THREE.Color(innerColor),
      emissiveIntensity: 0.38,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.BackSide,
    });

    // Pre-build 4 irregular jagged crispy flake geometries with subtle natural curvature!
    for (let v = 0; v < 4; v++) {
      const shape = new THREE.Shape();
      const sides = 5 + (v % 3);
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + v * 0.4;
        const rad = 0.042 + ((s * 37 + v * 19) % 10) * 0.0045;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad;
        if (s === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      // Slight natural convex curl so broken crust pieces look dimensional
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        pos.setZ(i, -(x * x + y * y) * 2.2);
      }
      geo.computeVertexNormals();
      this.shardGeos.push(geo);
    }
  }

  public setShardColors(outerColor: string, innerColor: string): void {
    this.outerShardMat.color.set(outerColor);
    this.outerShardMat.emissive.set(outerColor);
    this.innerShardMat.color.set(innerColor);
    this.innerShardMat.emissive.set(innerColor);
  }

  public setLayer2ShardColor(outerColor2: string): void {
    this.outerShard2Mat.color.set(outerColor2);
    this.outerShard2Mat.emissive.set(outerColor2);
  }

  /** Burst crisp 3D curved single- or double-layer contrast shell flakes from a fracture point */
  public spawnCrispyShards(
    worldPos: THREE.Vector3,
    worldNormal: THREE.Vector3,
    count: number,
    useLayer2 = false,
  ): void {
    const frontMat = useLayer2 ? this.outerShard2Mat : this.outerShardMat;
    for (let i = 0; i < count; i++) {
      if (this.shardCount >= this.maxShards) {
        // Recycle oldest sleeping shard to keep performance silky 60fps forever
        const oldIdx = this.bodies.findIndex((b) => b.kind === 'shard');
        if (oldIdx >= 0) {
          this.group.remove(this.bodies[oldIdx].object);
          this.bodies.splice(oldIdx, 1);
          this.shardCount--;
        }
      }

      const geo = this.shardGeos[Math.floor(Math.random() * this.shardGeos.length)];
      const flake = new THREE.Group();
      flake.add(new THREE.Mesh(geo, frontMat));
      flake.add(new THREE.Mesh(geo, this.innerShardMat));

      const scale = 0.55 + Math.random() * 1.05;
      flake.scale.setScalar(scale);
      flake.position.copy(worldPos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.22,
          Math.random() * 0.08,
          (Math.random() - 0.5) * 0.22,
        ),
      );
      flake.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      // Pop outward along fracture normal + random lateral scatter
      const vel = worldNormal
        .clone()
        .multiplyScalar(0.55 + Math.random() * 1.15)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 1.5,
            0.55 + Math.random() * 1.05,
            (Math.random() - 0.5) * 1.5,
          ),
        );

      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );

      this.group.add(flake);
      this.bodies.push({
        object: flake,
        velocity: vel,
        angularVelocity: angVel,
        radius: 0.012 * scale,
        bounces: 0,
        sleeping: false,
        kind: 'shard',
      });
      this.shardCount++;
    }
  }

  /** Detach an existing 3D topping / sprinkle / chocolate curl and let it tumble onto the studio desk */
  public addDetachedObject(
    object: THREE.Object3D,
    worldPos: THREE.Vector3,
    kickNormal: THREE.Vector3,
    radius: number,
    kind: FallingBody['kind'],
  ): void {
    object.position.copy(worldPos);
    this.group.add(object);

    // Gently bias detached resin charms & curls forward (+Z) so they tumble cleanly into view on tabletop!
    const vel = kickNormal
      .clone()
      .multiplyScalar(0.42 + Math.random() * 0.72)
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 1.05,
          0.65 + Math.random() * 0.68,
          0.45 + Math.random() * 0.75,
        ),
      );

    this.bodies.push({
      object,
      velocity: vel,
      angularVelocity: new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 8,
      ),
      radius,
      bounces: 0,
      sleeping: false,
      kind,
    });
  }

  public step(
    dt: number,
    squishyHalfExtents: [number, number, number],
    onBounce?: TabletopBounceCallback,
  ): void {
    const h = Math.min(dt, 0.033);
    const gravity = -9.6;
    const [hx, , hz] = squishyHalfExtents;

    for (const b of this.bodies) {
      if (b.sleeping) continue;

      b.velocity.y += gravity * h;
      b.object.position.addScaledVector(b.velocity, h);
      b.object.rotation.x += b.angularVelocity.x * h;
      b.object.rotation.y += b.angularVelocity.y * h;
      b.object.rotation.z += b.angularVelocity.z * h;

      // Gently nudge fallen items outside the loaf footprint so they collect cleanly around the squishy!
      if (b.object.position.y < 0.35) {
        const nx = b.object.position.x / (hx + 0.14);
        const nz = b.object.position.z / (hz + 0.14);
        const ellip = nx * nx + nz * nz;
        if (ellip < 1.0 && ellip > 1e-4) {
          const push = (1.0 - Math.sqrt(ellip)) * 4.5 * h;
          b.velocity.x += (nx / Math.sqrt(ellip)) * push;
          b.velocity.z += (nz / Math.sqrt(ellip)) * push;
        }
      }

      // Studio tabletop collision (y = radius)
      if (b.object.position.y <= b.radius) {
        b.object.position.y = b.radius;
        const impact = Math.abs(b.velocity.y);
        if (impact > 0.35) {
          b.bounces++;
          if (onBounce && b.bounces <= 2) {
            onBounce(Math.min(1, impact / 3.5), b.object.position.x, b.kind);
          }
          b.velocity.y *= -0.34;
          b.velocity.x *= 0.72;
          b.velocity.z *= 0.72;
          b.angularVelocity.multiplyScalar(0.62);
        } else {
          b.velocity.y = 0;
          b.velocity.x *= Math.exp(-9.0 * h);
          b.velocity.z *= Math.exp(-9.0 * h);
          b.angularVelocity.multiplyScalar(Math.exp(-10.0 * h));

          // Settle flat shards flush on the studio desk
          if (b.kind === 'shard') {
            b.object.rotation.x += (Math.PI / 2 - b.object.rotation.x) * 0.25;
          }

          if (b.velocity.lengthSq() < 0.0008 && b.angularVelocity.lengthSq() < 0.01) {
            b.sleeping = true;
          }
        }
      }
    }
  }

  public clear(): void {
    for (const b of this.bodies) {
      this.group.remove(b.object);
    }
    this.bodies = [];
    this.shardCount = 0;
  }

  public dispose(): void {
    this.clear();
    for (const g of this.shardGeos) g.dispose();
    this.outerShardMat.dispose();
    this.outerShard2Mat.dispose();
    this.innerShardMat.dispose();
  }
}
