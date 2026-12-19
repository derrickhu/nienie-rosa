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
  /** Measured inward displacement or reduction in span, never a contact timer. */
  compression: number;
  open: boolean;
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
  // A second, persistent rest shape. X/Z are offsets, Y a local thickness
  // change. Rest vertices and UVs stay fixed for picking and decorations.
  private imprint!: Float32Array;
  private hasImprint = false;
  private tempDisp!: Float32Array;
  private faceNormAcc!: Float32Array;
  private response!: SkinPreset['response'];
  // Permanent volume loss and its smoothed visible value, both per vertex.
  private drainTarget!: Float32Array;
  private drain!: Float32Array;
  private settling = 0;
  private drained = 0;
  public peakHeight = 0;

  public get spreadMargin(): number {
    return Math.max(0, -this.squashY - .12) * .34;
  }
  private readonly contactA = new THREE.Vector3();
  private readonly contactB = new THREE.Vector3();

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
    if (this.response !== skin.response && this.imprint) {
      this.imprint.fill(0);
      this.hasImprint = false;
    }
    this.response = skin.response;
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
    this.imprint = new Float32Array(n * 3);
    this.tempDisp = new Float32Array(n * 3);
    this.faceNormAcc = new Float32Array(n * 3);
    this.drainTarget = new Float32Array(n);
    this.drain = new Float32Array(n);
    this.resetDeformation();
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
    this.imprint.fill(0);
    this.hasImprint = false;
    this.drain.fill(0);
    this.drainTarget.fill(0);
    this.settling = 0;
    this.drained = 0;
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

  /** Losing filling draws the skin inward around the actual exit, including the
   * upper silhouette above a side puncture. Repeated losses saturate smoothly. */
  public drainAt(point: THREE.Vector3, amount: number): void {
    if (!(amount > 0)) return;
    const { restPositions: rest, halfExtents: [hx, hy, hz] } = this.meshData;
    const dose = Math.min(1 - this.drained, amount);
    this.drained += dose;
    const collapse = dose * this.response.collapse;
    for (let i = 0; i < this.drain.length; i++) {
      const dx = (rest[3 * i] - point.x) / hx;
      const dy = (rest[3 * i + 1] - point.y) / hy;
      const dz = (rest[3 * i + 2] - point.z) / hz;
      const local = Math.exp(-4.4 * dx * dx - .21 * dy * dy - .43 * dz * dz);
      const loss = 1 - Math.exp(-collapse * (.43 + 5.1 * local));
      this.drainTarget[i] += (.76 - this.drainTarget[i]) * loss;
    }
    this.settling = .5;
  }

  private measureCompression(poke: ActivePoke): number {
    const a = this.sampleDeformationAtRest(poke.localPoint, this.contactA);
    if (poke.mode === 'pair' && poke.pair) {
      const b = this.sampleDeformationAtRest(poke.pair.other, this.contactB);
      const span = poke.localPoint.distanceTo(poke.pair.other);
      return THREE.MathUtils.clamp(1 - a.distanceTo(b) / Math.max(.01, span), 0, 1);
    }
    const depth = a.sub(poke.localPoint).dot(poke.inwardDir);
    const height = this.meshData.halfExtents[1] * 2;
    return THREE.MathUtils.clamp(Math.max(depth / height, -this.squashY), 0, 1);
  }

  /** Redistribute the footprint around the contact patch. A bounded target
   * lets a second gesture reshape the first without accumulating runaway scale.
   * This runs only during deliberate shaping, never while resting or tapping. */
  private shapeContour(poke: ActivePoke, dt: number): void {
    const pair = poke.mode === 'pair' ? poke.pair : undefined;
    const pull = poke.mode === 'stretch' ? poke.pullVector : undefined;
    const slide = poke.mode === 'drag' || poke.mode === 'rub' ? poke.slide : undefined;
    const force = pair ? Math.abs(pair.amount) * 2 : pull ? pull.length() * 1.8
      : slide ? slide.length() * 6 : poke.mode === 'hold' ? (poke.depth - .32) * 4 : 0;
    if (force <= .05) return;

    const { restPositions: rest, halfExtents: [hx, hy, hz] } = this.meshData;
    const p = poke.localPoint;
    const cx = (pair ? (p.x + pair.other.x) * .5 : p.x) / hx;
    const cz = (pair ? (p.z + pair.other.z) * .5 : p.z) / hz;
    let ax = pair ? pair.other.x - p.x : 0;
    let az = pair ? pair.other.z - p.z : 0;
    const span = Math.hypot(ax, az);
    if (span > .01) { ax /= span; az /= span; }
    const weight = this.response.shapeMemory;
    const mix = 1 - Math.exp(-dt * Math.min(1, force) * (slide ? 8 : 3.4));
    const offsets = this.imprint;
    this.hasImprint = true;
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i] / hx, z = rest[i + 2] / hz;
      const height = rest[i + 1] / (hy * 2);
      const dx = x - cx, dz = z - cz;
      const d2 = dx * dx + dz * dz;
      const near = Math.exp(-1.22 * d2);
      const wide = Math.exp(-.58 * d2);
      // Round the original mold corners and let the sides belly out.
      const rounding = .47;
      let ox = x * (Math.sqrt(Math.max(.5, 1 - rounding * z * z)) - 1);
      let oz = z * (Math.sqrt(Math.max(.5, 1 - rounding * x * x)) - 1);
      let thickness: number;
      if (pair) {
        // Compress along the finger axis, bulge perpendicular to the pinch.
        const along = (dx * hx * ax + dz * hz * az) * pair.amount * wide;
        const across = (dz * hz * ax - dx * hx * az) * pair.amount * wide;
        ox += (along * ax + across * az * .55) / hx;
        oz += (along * az - across * ax * .55) / hz;
        thickness = -pair.amount * .42 * wide;
      } else if (pull || slide) {
        const v = pull ?? slide!;
        const carry = (.68 + height * .32) * near * (pull ? .64 : 1.35);
        ox += THREE.MathUtils.clamp(v.x * carry / hx, -.45, .45);
        oz += THREE.MathUtils.clamp(v.z * carry / hz, -.48, .48);
        thickness = pull ? THREE.MathUtils.clamp(pull.y / hy, -.32, .4) * near : -.25 * near;
      } else {
        // Low, broad thumb valley, flared rim and a flatter base. Side presses
        // push the near edge in while material escapes around it.
        const spread = (.46 + .13 * (1 - height)) * wide;
        const thumb = near * near;
        ox += dx * spread * .54 + poke.inwardDir.x * near * .28 - cx * thumb * .32;
        oz += dz * spread + poke.inwardDir.z * near * .38 - cz * thumb * .52;
        thickness = -.19 - .56 * near;
      }
      const a = mix * (.58 + .42 * wide);
      offsets[i] += (ox * hx * weight - offsets[i]) * a;
      offsets[i + 1] += (thickness * weight - offsets[i + 1]) * a;
      offsets[i + 2] += (oz * hz * weight - offsets[i + 2]) * a;
    }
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
    allowShaping = true,
  ): DeformationFeedback {
    const clampedDt = Math.min(dt, 0.033);
    const subSteps = 2;
    const h = clampedDt / subSteps;

    const { restPositions, halfExtents, neighborOffsets, neighborIndices, vertexCount } = this.meshData;
    const [hx, hy, hz] = halfExtents;

    const pair = activePoke?.mode === 'pair' ? activePoke.pair : undefined;
    const pressing = (activePoke?.mode === 'hold' && activePoke.depth > .12) ||
      (pair && pair.amount < -.22 && (activePoke?.holdDuration ?? 0) >= .12);
    if (!pressing) this.storedShellStress = 0;
    let open = false;
    const response = this.response;
    const softness = response.compliance + response.creep * (1 - Math.exp(-3 * (activePoke?.holdDuration ?? 0)));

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
      open = localState.coat < .2 || localState.dry < .45 || localState.crack >= .78;
      if (pressing) {
        if (this.stressDirection.dot(this.tmpDir) < .94 || activePoke.holdDuration <= clampedDt) {
          this.storedShellStress = 0;
          this.stressDirection.copy(this.tmpDir);
        }
        if (!open) {
          // Stage 1: Tactile shell tension + localized hairline spiderweb right under fingertip (~0.26s)
          effectiveDepthScale = .46 + .38 * Math.min(1, this.storedShellStress / Math.max(.05, this.shellYieldStrength));
          const stressAdd = clampedDt * (1.45 + activePoke.holdDuration * 1.65);
          this.storedShellStress += stressAdd;

          // Tight fingertip hairline pre-crack cone (cos 24° = 0.91 -> subtle spiderweb before breaking!)
          const pre = surfaceState.applyCrackStress(
            this.tmpDir,
            0.91,
            clampedDt * .45 * this.brittleness,
            this.brittleness,
          );
          newlyCracked += pre.deltaCrack * 2.4 + pre.newlyShatteredRatio * 1.5;

          if (this.storedShellStress >= this.shellYieldStrength && this.measureCompression(activePoke) >= .095) {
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
            this.applyTapImpulse(activePoke.localPoint, activePoke.inwardDir, 2.8 * softness, activePoke.radius);
            effectiveDepthScale = 1;
          }
        } else if (localState.crack >= .78) {
          // Stage 3: Plush deep Q-弹 squish + gentle fingertip-guided crumbling ONLY where thumb moves!
          effectiveDepthScale = 1.04;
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
    }

    // Loaded response controls the squeeze, the free spring controls rebound.
    const slide = activePoke?.mode === 'drag' || activePoke?.mode === 'rub' ? activePoke.slide : undefined;
    const targetSquash = pair ? -.025 - pair.amount * .29 : activePoke
      ? activePoke.mode === 'stretch' && activePoke.pullVector
        ? Math.min(0.26, activePoke.pullVector.y * 0.45)
        : -(activePoke.mode === 'hold' ? response.squash : response.squash * .57) *
          effectiveDepthScale * Math.min(1, activePoke.depth / .45)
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

    const globalK = activePoke ? Math.max(140, this.globalStiffness) : this.globalStiffness;
    // A partly emptied pouch no longer springs back like a full one.
    const lossDamping = Math.min(1, this.drained * 3) * 5;
    const globalDamp = pressing ? Math.max(16, this.globalDamping) : this.globalDamping + lossDamping;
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
    const damp = this.damping + lossDamping;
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
          const R = activePoke.radius * response.spread;

          if (pair) {
            const { other, amount } = pair;
            const ox = rx - other.x, oy = ry - other.y, oz = rz - other.z;
            const near = Math.exp(-d2 / .48), far = Math.exp(-(ox * ox + oy * oy + oz * oz) / .48);
            contact = Math.max(near, far);
            const pull = (far - near) * amount * .71 * Math.min(1.18, .56 + softness * .44);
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
            const influence = support * response.stretch * Math.exp(-d2 / (R * R * 1.9));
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
            // Softer materials displace a broader patch. Preserve a thin skin
            // between the fingertip and the table even in the shallowest mold.
            const depth = Math.min(activePoke.depth * effectiveDepthScale * softness,
              hy * 2 * (1 + this.squashY) * .91 / Math.max(.35, -activePoke.inwardDir.y));

            if (nd < 3.4) {
              const indent = Math.exp(-nd * nd * 1.42);
              contact = indent;
              // Blend the old imprint into the new one instead of stacking two
              // full depths and driving the surface right through the tabletop.
              targetX *= 1 - indent;
              targetY *= 1 - indent;
              targetZ *= 1 - indent;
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
    if (allowShaping && activePoke && response.shapeMemory && (open || shellBreakthrough)) {
      this.shapeContour(activePoke, clampedDt);
    }
    slide?.multiplyScalar(Math.exp(-clampedDt * 9));
    if (this.settling > 0) {
      this.settling -= clampedDt;
      const blend = this.settling <= 0 ? 1 : 1 - Math.exp(-clampedDt * 14);
      for (let i = 0; i < vertexCount; i++) this.drain[i] += (this.drainTarget[i] - this.drain[i]) * blend;
    }
    this.syncGeometries(0.011 + 0.008 * surfaceState.averageCoat);
    if (activePoke && (newlyCracked > .0022 || shellBreakthrough)) {
      crackWorldPoint = this.sampleDeformationAtRest(activePoke.localPoint, this.tmpCrackPt).applyMatrix4(meshMatrixWorld);
      crackWorldNormal = this.tmpCrackNorm.copy(activePoke.inwardDir).negate().transformDirection(meshMatrixWorld);
    }

    return {
      compression: activePoke && pressing ? this.measureCompression(activePoke) : 0,
      open,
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

  /** Interior pieces follow the local column, even if the nearer surface
   * is the bottom. Binding once avoids per-frame ray tests on mobile. */
  public bindInterior(point: THREE.Vector3): { topVert: number; bottomVert: number } {
    this.tmpVec.set(point.x, this.meshData.halfExtents[1] * 2, point.z);
    const topVert = this.findClosestVertex(this.tmpVec);
    this.tmpVec.y = 0;
    return { topVert, bottomVert: this.findClosestVertex(this.tmpVec) };
  }

  public sampleInterior(top: number, bottom: number, point: THREE.Vector3, out: THREE.Vector3): number {
    const rest = this.meshData.restPositions;
    const live = this.coreGeometry.attributes.position.array;
    const t = top * 3, b = bottom * 3;
    const height = Math.max(.01, rest[t + 1] - rest[b + 1]);
    const fraction = THREE.MathUtils.clamp((point.y - rest[b + 1]) / height, .32, .68);
    const gap = Math.max(0, live[t + 1] - live[b + 1]);
    out.set(
      point.x + (live[b] - rest[b]) * (1 - fraction) + (live[t] - rest[t]) * fraction,
      live[b + 1] + gap * fraction,
      point.z + (live[b + 2] - rest[b + 2]) * (1 - fraction) + (live[t + 2] - rest[t + 2]) * fraction,
    );
    return Math.min(1, gap / height);
  }

  /** Ultra-fast O(1) deformation lookup by pre-bound vertex index (2,000x faster on mobile WeChat!) */
  public sampleDeformationByVertex(vertexIdx: number, restPos: THREE.Vector3, outPos: THREE.Vector3): THREE.Vector3 {
    const idx = Math.min(this.meshData.vertexCount - 1, Math.max(0, vertexIdx));
    // Pressure, the liquid outlet and attached decorations use the exact
    // surface displacement. The contact may be between vertices.
    const rest = this.meshData.restPositions;
    const pos = this.coreGeometry.attributes.position.array;
    const j = idx * 3;
    outPos.set(
      restPos.x + pos[j] - rest[j],
      Math.max(.012, restPos.y + pos[j + 1] - rest[j + 1]),
      restPos.z + pos[j + 2] - rest[j + 2],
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
    // The elastic response already spreads the body while pressed. Crossfade
    // to the lasting contour on release rather than doubling the displacement.
    const retain = this.hasImprint ? Math.max(.25, 1 - Math.abs(this.squashY) * 1.8) : 0;
    const imprint = this.imprint;
    this.peakHeight = 0;
    const scaleXZ = Math.min(1.19, 1 / Math.pow(scaleY, .36));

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
      const loss = this.drain[i];
      corePos[i3] = (gx + dx + imprint[i3] * retain) * (1 - .21 * loss);
      corePos[i3 + 1] = Math.max(.012, (gy + dy) * (1 + imprint[i3 + 1] * retain) * (1 - loss));
      this.peakHeight = Math.max(this.peakHeight, corePos[i3 + 1]);
      corePos[i3 + 2] = (gz + dz + imprint[i3 + 2] * retain) * (1 - .39 * loss);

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
