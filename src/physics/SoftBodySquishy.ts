import * as THREE from 'three';
import { createSquishyGeometry, type SquishyMeshData } from './SquishyGeometry';
import type { ShapePreset, SkinPreset } from '../types/squishy';
import type { SurfaceStateMap } from '../materials/SurfaceStateMap';

export interface ActivePoke {
  /** Local-space contact point on rest surface */
  localPoint: THREE.Vector3;
  /** Inward push direction in local space */
  inwardDir: THREE.Vector3;
  /** Finger radius in world/local units */
  radius: number;
  /** Target indentation depth */
  depth: number;
  /** Optional stretch pull vector (for Stretch gesture) */
  pullVector?: THREE.Vector3;
  /** Mode for tactile shaping */
  mode: 'hold' | 'tap' | 'stretch' | 'drag' | 'rub' | 'pair';
  /** Tangential displacement carried by the moving finger, in local space. */
  slide?: THREE.Vector3;
  rubDistance?: number;
  pair?: { other: THREE.Vector3; amount: number };
  /** Time held in seconds (used for two-stage crispy shell yield!) */
  holdDuration: number;
}

export interface DeformationFeedback {
  /** Instantaneous peak deformation velocity (drives silicone squish audio!) */
  squishVelocity: number;
  /** Current total strain energy [0..1] */
  strainEnergy: number;
  /** Newly cracked shell ratio on this frame (drives ASMR crack grains + 3D shards!) */
  newlyCracked: number;
  /** True on exact frame when intact shell yields and breaks through */
  shellBreakthrough: boolean;
  /** Local world contact point where cracking happened */
  crackWorldPoint: THREE.Vector3 | null;
  crackWorldNormal: THREE.Vector3 | null;
}

/**
 * Viscoelastic soft-body squishy physics engine:
 * - Analytical concave finger indentation + Poisson volume-preserving lateral bulge
 * - Spring-damper elastic dynamics + Laplacian wave propagation (juicy jelly ripple!)
 * - Viscoelastic memory-foam plasticity (leaves real finger dimples that slowly rebound!)
 * - Two-stage crispy shell yield: intact dry crust resists firmly, then SNAPS & collapses deeply!
 * - Zero-allocation real-time smooth vertex normal recomputation for liquid studio reflections
 * - Synchronizes both Inner Core mesh and Outer Crispy Shell mesh (zero z-fighting!)
 */
export class SoftBodySquishy {
  public meshData!: SquishyMeshData;
  public coreGeometry!: THREE.BufferGeometry;
  public shellGeometry!: THREE.BufferGeometry;

  private disp!: Float32Array;
  private vel!: Float32Array;
  private plastic!: Float32Array;
  private tempDisp!: Float32Array;
  private faceNormAcc!: Float32Array;

  // Tactile parameters (explicitly differentiated across Water Jelly / Glitter / Slow Butter / Fluffy Mochi!)
  public stiffness = 64;
  public damping = 3.0;
  public globalStiffness = 240;
  public globalDamping = 4.5;
  public plasticity = 0.0;
  public reboundRate = 5.0;
  public shellYieldStrength = 0.24;
  public brittleness = 1.15;

  // Global Whole-Body "Duang-Duang" Pudding Jiggle Modes + Slow-Rebound Memory Squash!
  private squashY = 0;
  private squashVelY = 0;
  private globalPlasticY = 0;
  private shearX = 0;
  private shearVelX = 0;
  private shearZ = 0;
  private shearVelZ = 0;

  // Accumulated local pressure before two-stage breakthrough snap
  private storedShellStress = 0;
  private readonly stressDirection = new THREE.Vector3();

  // Reusable math scratch objects (zero GC in 60fps loop)
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpCrackPt = new THREE.Vector3();
  private readonly tmpCrackNorm = new THREE.Vector3();

  constructor(initialShape: ShapePreset, initialSkin: SkinPreset) {
    this.applySkinPhysics(initialSkin);
    this.rebuildShape(initialShape);
  }

  public applySkinPhysics(skin: SkinPreset): void {
    this.stiffness = skin.stiffness;
    this.damping = skin.damping;
    this.globalStiffness = skin.globalStiffness;
    this.globalDamping = skin.globalDamping;
    this.plasticity = skin.plasticity;
    this.reboundRate = skin.reboundRate;
    if (skin.plasticity < 0.05) {
      this.plastic?.fill(0);
      this.globalPlasticY = 0;
    }
  }

  public rebuildShape(shape: ShapePreset): void {
    if (this.coreGeometry) this.coreGeometry.dispose();
    if (this.shellGeometry) this.shellGeometry.dispose();

    this.meshData = createSquishyGeometry(shape);
    this.coreGeometry = this.meshData.geometry;
    // Clone geometry for the tightly conforming outer crispy shell
    this.shellGeometry = this.coreGeometry.clone();

    const n = this.meshData.vertexCount;
    this.disp = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.plastic = new Float32Array(n * 3);
    this.tempDisp = new Float32Array(n * 3);
    this.faceNormAcc = new Float32Array(n * 3);
    this.storedShellStress = 0;

    this.syncGeometries(0.011);
    // Compute generous static bounding sphere once (zero per-frame sphere recalculation!)
    this.coreGeometry.computeBoundingSphere();
    if (this.coreGeometry.boundingSphere) {
      this.coreGeometry.boundingSphere.radius *= 1.5;
    }
    this.shellGeometry.computeBoundingSphere();
    if (this.shellGeometry.boundingSphere) {
      this.shellGeometry.boundingSphere.radius *= 1.5;
    }
  }

  public resetDeformation(): void {
    this.disp.fill(0);
    this.vel.fill(0);
    this.plastic.fill(0);
    this.squashY = 0;
    this.squashVelY = 0;
    this.globalPlasticY = 0;
    this.shearX = 0;
    this.shearVelX = 0;
    this.shearZ = 0;
    this.shearVelZ = 0;
    this.storedShellStress = 0;
    const strainAttr = this.coreGeometry.attributes.aStrain as THREE.BufferAttribute;
    (strainAttr.array as Float32Array).fill(0);
    strainAttr.needsUpdate = true;
    this.syncGeometries(0.011);
  }

  /** Instant bouncy impulse (used by Tap gesture or charm drop) */
  public applyTapImpulse(
    localPoint: THREE.Vector3,
    inwardDir: THREE.Vector3,
    strength: number,
    radius: number,
  ): void {
    const { restPositions, vertexCount } = this.meshData;
    const invR2 = 1 / (radius * radius);

    for (let i = 0; i < vertexCount; i++) {
      const i3 = i * 3;
      const rx = restPositions[i3];
      const ry = restPositions[i3 + 1];
      const rz = restPositions[i3 + 2];

      const dx = rx - localPoint.x;
      const dy = ry - localPoint.y;
      const dz = rz - localPoint.z;
      const d2 = dx * dx + dy * dy + dz * dz;

      if (d2 < radius * radius * 5.2) {
        const g = Math.exp(-d2 * invR2 * 1.35);
        // Volume-preserving rim ring kicks slightly outward while center dips in!
        const bulgeRing = Math.exp(-Math.pow(Math.sqrt(d2) / radius - 1.35, 2) * 1.8) * 0.28;

        this.vel[i3] += inwardDir.x * strength * g + (dx / (Math.sqrt(d2) + 0.08)) * strength * bulgeRing;
        this.vel[i3 + 1] += inwardDir.y * strength * g + 0.14 * strength * bulgeRing;
        this.vel[i3 + 2] += inwardDir.z * strength * g + (dz / (Math.sqrt(d2) + 0.08)) * strength * bulgeRing;
      }
    }
  }

  /** Whole-body squash-and-stretch Q-弹 pudding jiggle impulse! */
  public applyGlobalBounce(intensity = 0.5, sideKickX = 0, sideKickZ = 0): void {
    this.squashVelY -= intensity * 3.4;
    this.shearVelX += sideKickX * 2.8;
    this.shearVelZ += sideKickZ * 2.8;
    const { restPositions, halfExtents, vertexCount } = this.meshData;
    const hy = halfExtents[1];
    for (let i = 0; i < vertexCount; i++) {
      const i3 = i * 3;
      const yFrac = Math.min(1, restPositions[i3 + 1] / (hy * 2));
      this.vel[i3] += (restPositions[i3] / halfExtents[0]) * intensity * 0.42 * yFrac;
      this.vel[i3 + 1] -= intensity * 1.05 * yFrac;
      this.vel[i3 + 2] += (restPositions[i3 + 2] / halfExtents[2]) * intensity * 0.42 * yFrac;
    }
  }

  /** Inject playful inertial jelly sway when user orbits camera or drags across the squishy! */
  public applyInertialSway(kickX: number, kickZ: number): void {
    this.shearVelX = Math.max(-3.2, Math.min(3.2, this.shearVelX + kickX));
    this.shearVelZ = Math.max(-3.2, Math.min(3.2, this.shearVelZ + kickZ));
  }

  /**
   * Step viscoelastic physics, evaluate crispy shell resistance/cracking,
   * recompute smooth vertex normals, and update Core + Shell geometries.
   */
  public step(
    dt: number,
    activePoke: ActivePoke | null,
    surfaceState: SurfaceStateMap,
    meshMatrixWorld: THREE.Matrix4,
  ): DeformationFeedback {
    const clampedDt = Math.min(dt, 0.033);
    const subSteps = 2;
    const h = clampedDt / subSteps;

    const { restPositions, halfExtents, neighborOffsets, neighborIndices, vertexCount } = this.meshData;
    const [hx, hy, hz] = halfExtents;

    if (activePoke?.mode !== 'hold') this.storedShellStress = 0;

    let newlyCracked = 0;
    let shellBreakthrough = false;
    let crackWorldPoint: THREE.Vector3 | null = null;
    let crackWorldNormal: THREE.Vector3 | null = null;

    // 1. Evaluate two-stage crispy shell yield resistance at active poke point
    let effectiveDepthScale = 1.0;
    if (activePoke) {
      this.tmpDir
        .set(
          activePoke.localPoint.x / hx,
          (activePoke.localPoint.y - hy) / hy,
          activePoke.localPoint.z / hz,
        )
        .normalize();

      const localState = surfaceState.sampleAtDir(this.tmpDir);
      if (activePoke.mode === 'hold') {
        if (this.stressDirection.dot(this.tmpDir) < .94 || activePoke.holdDuration <= clampedDt) {
          this.storedShellStress = 0;
          this.stressDirection.copy(this.tmpDir);
        }
        if (localState.dry >= .45 && localState.coat >= .2 && localState.crack < .78) {
          // Stage 1: Tactile shell tension + localized hairline spiderweb right under fingertip (~0.26s)
          effectiveDepthScale = 0.42 + 0.36 * (this.storedShellStress / Math.max(0.05, this.shellYieldStrength));
          const stressAdd = clampedDt * (1.45 + activePoke.holdDuration * 1.65);
          this.storedShellStress += stressAdd;

          // Tight fingertip hairline pre-crack cone (cos 24° = 0.91 -> subtle spiderweb before breaking!)
          const pre = surfaceState.applyCrackStress(
            this.tmpDir,
            0.91,
            clampedDt * 0.45 * this.brittleness,
            this.brittleness,
          );
          newlyCracked += pre.deltaCrack * 2.4 + pre.newlyShatteredRatio * 1.5;

          if (this.storedShellStress >= this.shellYieldStrength) {
            // Stage 2: Crisp THUMB-SIZED breakthrough (~5-7% per press -> 12-15 delicious crunches per loaf!)
            shellBreakthrough = true;
            this.storedShellStress = 0;
            const burst = surfaceState.applyCrackStress(
              this.tmpDir,
              0.84,
              1.1 / (.16 + .84 * localState.dry * this.brittleness),
              this.brittleness,
            );
            newlyCracked += burst.deltaCrack * 8.0 + burst.newlyShatteredRatio * 6.5 + 0.14;
            this.applyTapImpulse(activePoke.localPoint, activePoke.inwardDir, 4.2, activePoke.radius * 1.25);
          }
        } else if (localState.crack >= .78) {
          // Stage 3: Plush deep Q-弹 squish + gentle fingertip-guided crumbling ONLY where thumb moves!
          effectiveDepthScale = 1.15;
          const spread = surfaceState.applyCrackStress(
            this.tmpDir,
            0.88,
            clampedDt * 0.48 * this.brittleness,
            this.brittleness,
          );
          newlyCracked += spread.deltaCrack * 5.2 + spread.newlyShatteredRatio * 4.5;
        }
      } else if (activePoke.mode === 'rub' && activePoke.rubDistance && localState.dry >= .45) {
        effectiveDepthScale = 0.78;
        const rubCrack = surfaceState.applyCrackStress(
          this.tmpDir,
          0.88,
          Math.min(.6, activePoke.rubDistance * .007) * this.brittleness,
          this.brittleness,
        );
        newlyCracked += rubCrack.deltaCrack * 6.0 + rubCrack.newlyShatteredRatio * 5.0;
      } else if (activePoke.mode === 'stretch' && activePoke.pullVector) {
        const pullMag = activePoke.pullVector.length();
        if (pullMag > 0.12 && localState.dry >= .45) {
          const tear = surfaceState.applyCrackStress(
            this.tmpDir,
            0.82,
            clampedDt * pullMag * 0.65 * this.brittleness,
            this.brittleness,
          );
          newlyCracked += tear.deltaCrack * 4.8 + tear.newlyShatteredRatio * 4.0;
        }
      }
      activePoke.rubDistance = 0;

      if (newlyCracked > 0.0025 || shellBreakthrough) {
        this.tmpCrackPt.copy(activePoke.localPoint).applyMatrix4(meshMatrixWorld);
        this.tmpCrackNorm
          .copy(activePoke.inwardDir)
          .negate()
          .transformDirection(meshMatrixWorld)
          .normalize();
        crackWorldPoint = this.tmpCrackPt;
        crackWorldNormal = this.tmpCrackNorm;
      }
    }

    // 1.5 Step Whole-Body Spring Modes (wild 4-oscillation jelly wobble vs 3.5-second slow-rebound butter!)
    const pair = activePoke?.mode === 'pair' ? activePoke.pair : undefined;
    const slide = activePoke?.mode === 'drag' || activePoke?.mode === 'rub' ? activePoke.slide : undefined;
    const targetSquash = pair ? -.025 - pair.amount * .29 : activePoke
      ? activePoke.mode === 'stretch' && activePoke.pullVector
        ? Math.min(0.26, activePoke.pullVector.y * 0.45)
        : -(activePoke.mode === 'hold' ? .195 : .13) * effectiveDepthScale * Math.min(1, activePoke.depth / .42)
      : this.globalPlasticY;
    const targetShearX = pair ? 0 : slide ? slide.x * .64 : activePoke
      ? activePoke.mode === 'stretch' && activePoke.pullVector
        ? activePoke.pullVector.x * 0.12
        : (activePoke.localPoint.x / hx) * -0.09
      : 0;
    const targetShearZ = pair ? 0 : slide ? slide.z * .64 : activePoke
      ? activePoke.mode === 'stretch' && activePoke.pullVector
        ? activePoke.pullVector.z * 0.12
        : (activePoke.localPoint.z / hz) * -0.09
      : 0;

    if (activePoke && activePoke.mode !== 'stretch' && this.plasticity > 0.05) {
      const imprintGoal = targetSquash * this.plasticity * 0.72;
      this.globalPlasticY += (imprintGoal - this.globalPlasticY) * Math.min(1, clampedDt * 8.5);
    } else {
      this.globalPlasticY *= Math.exp(-this.reboundRate * clampedDt);
    }

    const globalK = this.globalStiffness;
    const globalDamp = this.globalDamping;
    for (let g = 0; g < 2; g++) {
      const gh = clampedDt * 0.5;
      this.squashVelY += ((targetSquash - this.squashY) * globalK - this.squashVelY * globalDamp) * gh;
      this.squashY = Math.max(-0.44, Math.min(0.36, this.squashY + this.squashVelY * gh));

      this.shearVelX += ((targetShearX - this.shearX) * (globalK * 0.85) - this.shearVelX * (globalDamp * 0.92)) * gh;
      this.shearX = Math.max(-0.36, Math.min(0.36, this.shearX + this.shearVelX * gh));

      this.shearVelZ += ((targetShearZ - this.shearZ) * (globalK * 0.85) - this.shearVelZ * (globalDamp * 0.92)) * gh;
      this.shearZ = Math.max(-0.36, Math.min(0.36, this.shearZ + this.shearVelZ * gh));
    }

    // 2. Integrate viscoelastic soft-body substeps
    const k = this.stiffness;
    const damp = this.damping;
    // Keep the skin attached while the finger is down. On release each material
    // immediately returns to its own stiffness, damping and shape memory.
    const grip = !activePoke ? 0 : activePoke.mode === 'hold' ? 115 : 242;
    const plasticRate = this.plasticity;
    const rebound = this.reboundRate;

    let maxVel = 0;
    let totalStrain = 0;

    for (let s = 0; s < subSteps; s++) {
      // Compute target displacement from active finger interaction
      for (let i = 0; i < vertexCount; i++) {
        const i3 = i * 3;
        const rx = restPositions[i3];
        const ry = restPositions[i3 + 1];
        const rz = restPositions[i3 + 2];

        let targetX = this.plastic[i3];
        let targetY = this.plastic[i3 + 1];
        let targetZ = this.plastic[i3 + 2];

        let contact = 0;
        if (activePoke) {
          const px = activePoke.localPoint.x;
          const py = activePoke.localPoint.y;
          const pz = activePoke.localPoint.z;
          const dx = rx - px;
          const dy = ry - py;
          const dz = rz - pz;
          const d2 = dx * dx + dy * dy + dz * dz;
          const R = activePoke.radius;

          if (pair) {
            const { other, amount } = pair;
            const ox = rx - other.x, oy = ry - other.y, oz = rz - other.z;
            const near = Math.exp(-d2 / .48), far = Math.exp(-(ox * ox + oy * oy + oz * oz) / .48);
            contact = Math.max(near, far);
            const pull = (far - near) * amount * .71;
            targetX += (other.x - px) * pull;
            targetZ += (other.z - pz) * pull;
            const bridge = Math.min(1, (near + far) * .8);
            targetY += (other.y - py) * pull - amount * (ry / (hy * 2)) * .28 * bridge - .055 * (near + far);
          } else if (activePoke.mode === 'stretch' && activePoke.pullVector) {
            // Pull & elongate smoothly with volume-preserving lateral thinning (necking)
            const pull = activePoke.pullVector;
            const pullLen = pull.length();
            // The underside stays on the table while the contact patch elongates.
            const support = .18 + .82 * Math.min(1, ry / hy);
            const influence = support * Math.exp(-d2 / (R * R * 1.9));
            contact = influence;
            targetX += pull.x * influence;
            targetY += pull.y * influence;
            targetZ += pull.z * influence;

            // Lateral necking perpendicular to pull direction
            if (pullLen > 0.02) {
              const neck = Math.min(0.28, pullLen * 0.24) * (1 - influence * 0.5) * Math.exp(-d2 / (R * R * 6.0));
              const cx = rx / hx;
              const cz = rz / hz;
              targetX -= cx * neck * 0.32;
              targetZ -= cz * neck * 0.32;
            }
          } else {
            // Concave super-Gaussian finger indent + Poisson lateral volume-preserving bulge!
            const d = Math.sqrt(d2);
            const nd = d / R;
            const depth = activePoke.depth * effectiveDepthScale;

            if (nd < 3.4) {
              const indent = Math.exp(-nd * nd * 1.42);
              contact = indent;
              if (slide) {
                const weight = indent * (activePoke.mode === 'rub' ? 1.16 : .92);
                targetX += slide.x * weight;
                targetZ += slide.z * weight;
              }
              const ix = activePoke.inwardDir.x * depth * indent;
              const iy = activePoke.inwardDir.y * depth * indent;
              const iz = activePoke.inwardDir.z * depth * indent;
              targetX += ix;
              targetY += iy;
              targetZ += iz;

              // Generous Poisson outward bulge ring surrounding finger crater (juicy plump Q-弹 silicone volume!)
              // Lateral expansion already comes from volume-preserving global squash.
              // Keep the local ridge close to the finger instead of pushing both ends out.
              const bulgeEnv = Math.exp(-Math.pow(nd - 0.94, 2) * 3.5) * depth * 0.24;
              const radLen = Math.hypot(dx, dz) + 0.08;
              const bx = (dx / radLen) * bulgeEnv;
              const bz = (dz / radLen) * bulgeEnv;
              targetX += bx;
              targetZ += bz;
              targetY += bulgeEnv * 0.54 * (ry / (hy * 2));

              // Sculpted deep memory-foam thumbprint crater! Captures ~95% depth in 0.35s on Slow Butter!
              if (indent > 0.14 && plasticRate > 0.02) {
                const imp = Math.min(1, plasticRate * h * 18.0);
                const goalX = (ix + bx * 0.32) * plasticRate;
                const goalY = (iy + bulgeEnv * 0.16 * (ry / (hy * 2))) * plasticRate;
                const goalZ = (iz + bz * 0.32) * plasticRate;
                this.plastic[i3] += (goalX - this.plastic[i3]) * imp;
                this.plastic[i3 + 1] += (goalY - this.plastic[i3 + 1]) * imp;
                this.plastic[i3 + 2] += (goalZ - this.plastic[i3 + 2]) * imp;
              }
            }
          }
        }

        // Slow viscoelastic recovery of memory-foam imprint back to zero
        const recDecay = Math.exp(-rebound * h);
        this.plastic[i3] *= recDecay;
        this.plastic[i3 + 1] *= recDecay;
        this.plastic[i3 + 2] *= recDecay;

        // Spring-damper integration
        const curX = this.disp[i3];
        const curY = this.disp[i3 + 1];
        const curZ = this.disp[i3 + 2];

        const stiffness = k + grip * contact;
        const damping = damp + (grip > 150 ? 22 : 14) * contact;
        const ax = (targetX - curX) * stiffness - this.vel[i3] * damping;
        const ay = (targetY - curY) * stiffness - this.vel[i3 + 1] * damping;
        const az = (targetZ - curZ) * stiffness - this.vel[i3 + 2] * damping;

        this.vel[i3] += ax * h;
        this.vel[i3 + 1] += ay * h;
        this.vel[i3 + 2] += az * h;

        let nx = curX + this.vel[i3] * h;
        let ny = curY + this.vel[i3 + 1] * h;
        let nz = curZ + this.vel[i3 + 2] * h;

        // Soft studio tabletop collision constraint (y >= 0.012) — squishes flat onto desk!
        const finalY = ry + ny;
        if (finalY < 0.012) {
          const pushUp = 0.012 - finalY;
          ny += pushUp;
          if (this.vel[i3 + 1] < 0) this.vel[i3 + 1] *= -0.12;
          // Squishing against table spreads base laterally (hyper-tactile!)
          const rHoriz = Math.hypot(rx, rz) + 0.05;
          nx += (rx / rHoriz) * pushUp * 0.45;
          nz += (rz / rHoriz) * pushUp * 0.45;
        }

        this.tempDisp[i3] = nx;
        this.tempDisp[i3 + 1] = ny;
        this.tempDisp[i3 + 2] = nz;
      }

      // 3. Fast Laplacian neighbor coupling pass -> propagates silky elastic surface waves & prevents self-folding!
      const smoothAlpha = 0.16;
      for (let i = 0; i < vertexCount; i++) {
        const start = neighborOffsets[i];
        const end = neighborOffsets[i + 1];
        const count = end - start;
        const i3 = i * 3;
        if (count === 0) {
          this.disp[i3] = this.tempDisp[i3];
          this.disp[i3 + 1] = this.tempDisp[i3 + 1];
          this.disp[i3 + 2] = this.tempDisp[i3 + 2];
          continue;
        }
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (let e = start; e < end; e++) {
          const nb3 = neighborIndices[e] * 3;
          sx += this.tempDisp[nb3];
          sy += this.tempDisp[nb3 + 1];
          sz += this.tempDisp[nb3 + 2];
        }
        const inv = 1 / count;
        this.disp[i3] = this.tempDisp[i3] + (sx * inv - this.tempDisp[i3]) * smoothAlpha;
        this.disp[i3 + 1] = this.tempDisp[i3 + 1] + (sy * inv - this.tempDisp[i3 + 1]) * smoothAlpha;
        this.disp[i3 + 2] = this.tempDisp[i3 + 2] + (sz * inv - this.tempDisp[i3 + 2]) * smoothAlpha;

        if (s === subSteps - 1) {
          const vMag = Math.hypot(this.vel[i3], this.vel[i3 + 1], this.vel[i3 + 2]);
          if (vMag > maxVel) maxVel = vMag;
          const dMag = Math.hypot(this.disp[i3], this.disp[i3 + 1], this.disp[i3 + 2]);
          totalStrain += dMag;
        }
      }
    }

    // 4. Write deformed positions, compute strain attribute, and recompute smooth normals for Core + Shell
    slide?.multiplyScalar(Math.exp(-clampedDt * 9));
    this.syncGeometries(0.011 + 0.008 * surfaceState.averageCoat);

    return {
      squishVelocity: Math.min(1, maxVel / 3.2),
      strainEnergy: Math.min(1, totalStrain / (vertexCount * 0.16)),
      newlyCracked,
      shellBreakthrough,
      crackWorldPoint,
      crackWorldNormal,
    };
  }

  /** Pre-bind any charm, topping, or drizzle anchor to its closest rest vertex ONCE for O(1) 60fps lookup! */
  public findClosestVertex(restPos: THREE.Vector3): number {
    const { restPositions, vertexCount } = this.meshData;
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < vertexCount; i++) {
      const i3 = i * 3;
      const dx = restPositions[i3] - restPos.x;
      const dy = restPositions[i3 + 1] - restPos.y;
      const dz = restPositions[i3 + 2] - restPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /** Ultra-fast O(1) deformation lookup by pre-bound vertex index (2,000x faster on mobile WeChat!) */
  public sampleDeformationByVertex(vertexIdx: number, restPos: THREE.Vector3, outPos: THREE.Vector3): THREE.Vector3 {
    const idx = Math.min(this.meshData.vertexCount - 1, Math.max(0, vertexIdx));
    const start = this.meshData.neighborOffsets[idx];
    const end = this.meshData.neighborOffsets[idx + 1];
    let avgX = this.disp[idx * 3];
    let avgY = this.disp[idx * 3 + 1];
    let avgZ = this.disp[idx * 3 + 2];
    let wSum = 1.0;

    for (let e = start; e < end; e++) {
      const nb3 = this.meshData.neighborIndices[e] * 3;
      avgX += this.disp[nb3] * 0.45;
      avgY += this.disp[nb3 + 1] * 0.45;
      avgZ += this.disp[nb3 + 2] * 0.45;
      wSum += 0.45;
    }

    const [hx, hy, hz] = this.meshData.halfExtents;
    const fullH = Math.max(0.1, hy * 2);
    const scaleY = Math.max(0.58, 1 + this.squashY);
    const scaleXZ = 1 / Math.sqrt(scaleY); // True volume-preserving whole-body plumpness!
    const globalX = (restPos.x * scaleXZ - restPos.x) + this.shearX * Math.pow(Math.max(0, restPos.y / fullH), 1.35);
    const globalY = restPos.y * scaleY - restPos.y;
    const globalZ = (restPos.z * scaleXZ - restPos.z) + this.shearZ * Math.pow(Math.max(0, restPos.y / fullH), 1.35);

    const radialFrac = Math.min(
      1,
      Math.hypot(restPos.x / hx, (restPos.y - hy) / hy, restPos.z / hz),
    );
    const atten = 0.62 + 0.38 * radialFrac;

    let deformedY = Math.max(0.05, restPos.y + globalY + (avgY / wSum) * atten);
    // For internal charms (`radialFrac < 0.92`), clamp cleanly below the deformed outer surface vertex
    // so penguins & snowmen NEVER poke out through the top of a deeply squished jelly crater!
    if (radialFrac < 0.92) {
      const corePosArr = this.coreGeometry.attributes.position.array as Float32Array;
      const surfY = corePosArr[idx * 3 + 1];
      if (surfY > 0.14 && deformedY > surfY - 0.10) {
        deformedY = Math.max(0.05, surfY - 0.10);
      }
    }

    outPos.set(
      restPos.x + globalX + (avgX / wSum) * atten,
      deformedY,
      restPos.z + globalZ + (avgZ / wSum) * atten,
    );
    return outPos;
  }

  public sampleNormalByVertex(vertexIdx: number, outNormal: THREE.Vector3): THREE.Vector3 {
    const idx = Math.min(this.meshData.vertexCount - 1, Math.max(0, vertexIdx));
    const normArr = this.coreGeometry.attributes.normal.array as Float32Array;
    const i3 = idx * 3;
    return outNormal.set(normArr[i3], normArr[i3 + 1], normArr[i3 + 2]).normalize();
  }

  public sampleStrainByVertex(vertexIdx: number): number {
    const idx = Math.min(this.meshData.vertexCount - 1, Math.max(0, vertexIdx));
    const strainArr = this.coreGeometry.attributes.aStrain.array as Float32Array;
    return strainArr[idx];
  }

  public sampleDeformationAtRest(restPos: THREE.Vector3, outPos: THREE.Vector3): THREE.Vector3 {
    return this.sampleDeformationByVertex(this.findClosestVertex(restPos), restPos, outPos);
  }

  public sampleStrainAtRest(restPos: THREE.Vector3): number {
    return this.sampleStrainByVertex(this.findClosestVertex(restPos));
  }

  public sampleNormalAtRest(restPos: THREE.Vector3, outNormal: THREE.Vector3): THREE.Vector3 {
    return this.sampleNormalByVertex(this.findClosestVertex(restPos), outNormal);
  }

  /** Fast zero-GC update of Core positions, smooth vertex normals, strain, and conforming Shell mesh */
  private syncGeometries(shellOffset: number): void {
    const { restPositions, vertexCount } = this.meshData;
    const corePosAttr = this.coreGeometry.attributes.position as THREE.BufferAttribute;
    const coreNormAttr = this.coreGeometry.attributes.normal as THREE.BufferAttribute;
    const strainAttr = this.coreGeometry.attributes.aStrain as THREE.BufferAttribute;
    const shellPosAttr = this.shellGeometry.attributes.position as THREE.BufferAttribute;
    const shellNormAttr = this.shellGeometry.attributes.normal as THREE.BufferAttribute;
    const shellStrainAttr = this.shellGeometry.attributes.aStrain as THREE.BufferAttribute;

    const corePos = corePosAttr.array as Float32Array;
    const coreNorm = coreNormAttr.array as Float32Array;
    const strainArr = strainAttr.array as Float32Array;
    const shellPos = shellPosAttr.array as Float32Array;
    const shellNorm = shellNormAttr.array as Float32Array;
    const shellStrain = shellStrainAttr.array as Float32Array;

    // 1. Update Core deformed positions (Whole-body Q-弹 pudding squash/sway + local finger crater!)
    const fullH = Math.max(0.1, this.meshData.halfExtents[1] * 2);
    const scaleY = Math.max(0.58, 1 + this.squashY);
    const scaleXZ = 1 / Math.sqrt(scaleY);

    for (let i = 0; i < vertexCount; i++) {
      const i3 = i * 3;
      const rx = restPositions[i3];
      const ry = restPositions[i3 + 1];
      const rz = restPositions[i3 + 2];
      const yPow = Math.pow(Math.max(0, ry / fullH), 1.35);

      const gx = rx * scaleXZ + this.shearX * yPow;
      const gy = ry * scaleY;
      const gz = rz * scaleXZ + this.shearZ * yPow;

      const dx = this.disp[i3];
      const dy = this.disp[i3 + 1];
      const dz = this.disp[i3 + 2];
      corePos[i3] = gx + dx;
      corePos[i3 + 1] = Math.max(0.012, gy + dy);
      corePos[i3 + 2] = gz + dz;

      const s = Math.min(1, (Math.hypot(dx, dy, dz) + Math.abs(this.squashY) * 0.55) * 3.2);
      strainArr[i] = s;
      shellStrain[i] = s;
    }

    // 2. Fast indexed face-area-weighted vertex normal accumulation
    this.faceNormAcc.fill(0);
    const idxArr = this.coreGeometry.index!.array;
    for (let t = 0; t < idxArr.length; t += 3) {
      const a = idxArr[t] * 3;
      const b = idxArr[t + 1] * 3;
      const c = idxArr[t + 2] * 3;

      const abx = corePos[b] - corePos[a];
      const aby = corePos[b + 1] - corePos[a + 1];
      const abz = corePos[b + 2] - corePos[a + 2];

      const acx = corePos[c] - corePos[a];
      const acy = corePos[c + 1] - corePos[a + 1];
      const acz = corePos[c + 2] - corePos[a + 2];

      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      this.faceNormAcc[a] += nx;
      this.faceNormAcc[a + 1] += ny;
      this.faceNormAcc[a + 2] += nz;
      this.faceNormAcc[b] += nx;
      this.faceNormAcc[b + 1] += ny;
      this.faceNormAcc[b + 2] += nz;
      this.faceNormAcc[c] += nx;
      this.faceNormAcc[c + 1] += ny;
      this.faceNormAcc[c + 2] += nz;
    }

    // 3. Normalize smooth normals & offset Outer Crispy Shell cleanly outside Core
    for (let i = 0; i < vertexCount; i++) {
      const i3 = i * 3;
      const nx = this.faceNormAcc[i3];
      const ny = this.faceNormAcc[i3 + 1];
      const nz = this.faceNormAcc[i3 + 2];
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      const ux = nx * inv;
      const uy = ny * inv;
      const uz = nz * inv;

      coreNorm[i3] = ux;
      coreNorm[i3 + 1] = uy;
      coreNorm[i3 + 2] = uz;

      shellNorm[i3] = ux;
      shellNorm[i3 + 1] = uy;
      shellNorm[i3 + 2] = uz;

      shellPos[i3] = corePos[i3] + ux * shellOffset;
      shellPos[i3 + 1] = Math.max(0.008, corePos[i3 + 1] + uy * shellOffset);
      shellPos[i3 + 2] = corePos[i3 + 2] + uz * shellOffset;
    }

    corePosAttr.needsUpdate = true;
    coreNormAttr.needsUpdate = true;
    strainAttr.needsUpdate = true;
    shellPosAttr.needsUpdate = true;
    shellNormAttr.needsUpdate = true;
    shellStrainAttr.needsUpdate = true;
  }

  public getRestPositionByVertex(vertexIndex: number, out = this.tmpVec): THREE.Vector3 {
    const i3 = vertexIndex * 3;
    return out.set(
      this.meshData.restPositions[i3],
      this.meshData.restPositions[i3 + 1],
      this.meshData.restPositions[i3 + 2],
    );
  }
}
