import { FillingStrand } from './FillingStrand';
import * as THREE from 'three';
import type { LavaPreset } from '../types/squishy';

interface LavaDrop {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  baseRadius: number;
  age: number;
  state: 'ooze' | 'slide' | 'puddle';
  targetPuddleScale: number;
  puddleProgress: number;
}

/**
 * Real-Time 3D Viscous Molten Lava / Filling Ooze Engine (100% WeChat iOS/Android safe!):
 * - When squeezing a lava-filled crispy rice cake or squishy, glossy viscous molten filling
 *   (cheese / salted egg yolk / matcha / berry jam / dark chocolate) bursts out of the crack/finger point,
 *   creeps slowly down the side walls as elongated glossy drips, and expands smoothly into glistening
 *   overlapping puddles across the white studio tabletop!
 */
export class LavaOozeSystem {
  public readonly group = new THREE.Group();
  public drops: LavaDrop[] = [];

  private readonly maxDrops = 110;
  private readonly dropGeo = new THREE.SphereGeometry(1, 14, 10);
  private readonly strand: FillingStrand;
  private squeezedFor = 0;
  private pulseIn = 0;
  private feeding = false;
  private readonly mat: THREE.MeshPhysicalMaterial;

  private viscosity = 0.84;
  private active = false;
  public lavaRemaining = 0; // 0..1 remaining liquid inside core

  constructor() {
    this.mat = new THREE.MeshPhysicalMaterial({
      color: '#ffbe34',
      emissive: new THREE.Color('#e89614'),
      emissiveIntensity: 0.24,
      roughness: 0.21,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: .16,
    });
    this.strand = new FillingStrand(this.mat);
    this.group.add(this.strand.mesh);
  }

  public configure(preset: LavaPreset | null, fillLevel: number): void {
    this.clear();
    if (!preset || fillLevel <= 0) {
      this.active = false;
      this.lavaRemaining = 0;
      return;
    }
    this.active = true;
    this.lavaRemaining = Math.max(0, Math.min(1, fillLevel));
    this.viscosity = preset.viscosity;
    this.mat.color.set(preset.color);
    this.mat.emissive.set(preset.emissive);
  }

  public isActive(): boolean {
    return this.active && this.lavaRemaining > 0;
  }

  public release(): void {
    this.squeezedFor = this.pulseIn = 0;
    this.feeding = false;
  }

  /** The shell must already be open and the surface must stay compressed.
   * Returns the amount lost, so both the reservoir and body use the same dose. */
  public squeeze(dt: number, compression: number, point: THREE.Vector3, normal: THREE.Vector3,
    halfExtents: [number, number, number]): number {
    if (!this.isActive() || compression < .21) {
      this.release();
      return 0;
    }
    this.squeezedFor += dt;
    if (this.squeezedFor < .065) return 0;
    this.feeding = true;
    this.strand.feed(point, normal, compression);
    this.pulseIn -= dt;
    if (this.pulseIn > 0) return 0;
    const before = this.lavaRemaining;
    const intensity = THREE.MathUtils.clamp(compression * 1.36, .32, 1);
    this.pulseIn = .15 + this.viscosity * .16 - .075 * intensity;
    this.emitBurst(point, normal, intensity, halfExtents);
    return before - this.lavaRemaining;
  }

  /**
   * Burst a luscious stream of viscous molten lava globules from a squeeze / crack point!
   * Returns true if lava actually oozed (drives `lava_ooze` ASMR sound!).
   */
  public emitBurst(
    worldPoint: THREE.Vector3,
    worldNormal: THREE.Vector3,
    intensity: number,
    halfExtents: [number, number, number],
  ): boolean {
    if (!this.isActive()) return false;

    const count = Math.min(Math.ceil(this.lavaRemaining / .011), Math.round(2 + intensity * 6));
    this.lavaRemaining = Math.max(0, this.lavaRemaining - count * .011);
    if (this.lavaRemaining < .005) this.lavaRemaining = 0;

    const flowScale = Math.min(1.2, halfExtents[2] / .52);
    for (let i = 0; i < count; i++) {
      if (this.drops.length >= this.maxDrops) {
        const old = this.drops.shift();
        if (old) this.group.remove(old.mesh);
      }

      const radius = .045 + Math.random() * .034;
      const mesh = new THREE.Mesh(this.dropGeo, this.mat);
      mesh.scale.set(radius * 1.15, radius * 0.85, radius * 1.15);

      // Start right at the squeeze/crack aperture, slightly biased toward the front-camera side (+Z)
      // so the player watches thick glossy cheese/jam spill right over the front edge!
      const jitterX = (Math.random() - .5) * .105;
      const jitterZ = (Math.random() - .5) * .095;
      mesh.position.set(
        worldPoint.x + jitterX,
        Math.max(0.08, worldPoint.y + (Math.random() - 0.25) * 0.06),
        worldPoint.z + jitterZ,
      );

      // Viscous squirt: oozes gently outward & slightly forward (+Z) rather than flying far away
      const outSpeed = (0.35 + Math.random() * 0.65) * (1.25 - this.viscosity * 0.45);
      const vel = new THREE.Vector3(
        worldNormal.x * outSpeed + (Math.random() - 0.5) * 0.55,
        0.16 + Math.random() * 0.28,
        (worldNormal.z * outSpeed + (worldPoint.z < -.1 ? -.54 : .54)) * flowScale,
      );

      this.group.add(mesh);
      this.drops.push({
        mesh,
        vel,
        baseRadius: radius,
        age: 0,
        state: 'ooze',
        targetPuddleScale: radius * (2.35 + Math.random() * 1.4),
        puddleProgress: 0,
      });
    }

    return true;
  }

  public step(dt: number, halfExtents: [number, number, number]): void {
    this.strand.step(dt, this.feeding, this.viscosity, halfExtents);
    if (this.drops.length === 0) return;
    const h = Math.min(dt, 0.033);
    const [hx, hy, hz] = halfExtents;
    const gravity = -3.4 * (1.35 - this.viscosity * 0.55); // Thick creamy honey-like gravity!

    for (const d of this.drops) {
      d.age += h;

      if (d.state === 'puddle') {
        if (d.puddleProgress < 1) {
          d.puddleProgress = Math.min(1, d.puddleProgress + h * (1.45 - this.viscosity * 0.55));
          const ease = 1 - Math.pow(1 - d.puddleProgress, 3);
          const r = d.baseRadius * 1.1 + (d.targetPuddleScale - d.baseRadius * 1.1) * ease;
          // Organic slightly asymmetric glossy puddle pooling flat on tabletop!
          d.mesh.scale.set(r * 1.08, 0.055 + (1 - ease) * 0.06, r * 0.94);
          d.mesh.position.y = 0.011;
        }
        continue;
      }

      // Viscous air/surface flow
      d.vel.y += gravity * h;
      const drag = Math.exp(-(2.4 + this.viscosity * 2.6) * h);
      d.vel.x *= drag;
      d.vel.z *= drag;
      d.mesh.position.addScaledVector(d.vel, h);

      // Cling & slide smoothly around outer side walls of the squishy loaf!
      const nx = d.mesh.position.x / (hx + 0.03);
      const nz = d.mesh.position.z / (hz + 0.03);
      const horiz = nx * nx + nz * nz;
      if (d.mesh.position.y < hy * 1.95 && d.mesh.position.y > 0.04 && horiz < 1.05 && horiz > 1e-4) {
        d.state = 'slide';
        const inv = 1 / Math.sqrt(horiz);
        // Push gently out onto the side wall so thick lava drapes & runs down the front face!
        d.mesh.position.x += nx * inv * 0.85 * h;
        d.mesh.position.z += nz * inv * 0.95 * h;
        d.vel.y = Math.max(d.vel.y, -(0.65 - this.viscosity * 0.25));
      }

      // Elongate vertically into a thick luscious dripping teardrop while sliding!
      const speedY = Math.min(1.6, Math.abs(d.vel.y));
      const stretch = 1.0 + speedY * 0.65;
      const thin = 1 / Math.sqrt(stretch);
      d.mesh.scale.set(d.baseRadius * thin * 1.06, d.baseRadius * stretch, d.baseRadius * thin * 1.06);

      // Reach studio tabletop -> smoothly flatten into a glistening molten lava puddle!
      if (d.mesh.position.y <= 0.024) {
        d.state = 'puddle';
        d.mesh.position.y = 0.011;
        d.mesh.rotation.set(0, Math.random() * Math.PI * 2, 0);
        d.vel.set(0, 0, 0);
      }
    }
  }

  public clear(): void {
    for (const d of this.drops) {
      this.group.remove(d.mesh);
    }
    this.release();
    this.strand.mesh.visible = false;
    this.drops = [];
  }

  public dispose(): void {
    this.clear();
    this.dropGeo.dispose();
    this.strand.dispose();
    this.mat.dispose();
  }
}
