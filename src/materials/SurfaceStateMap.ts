import * as THREE from 'three';
import { dirToOctUV, octUVToDir } from '../physics/SquishyGeometry';

/**
 * Dual-Layer Seamless Octahedral Surface State Maps (0 UV seams across all 6 faces!):
 *
 * Map 1 (`texture`, 192x192 RGBA):
 *   R = coat1         [0..1] (Primary crispy wax/glaze layer)
 *   G = dryness       [0..1] (Blow-dry curing progress: wet glossy glaze -> crisp matte wax)
 *   B = crackDamage   [0..1] (Progressive local Voronoi crack stress)
 *   A = velvetFlock   [0..1] (Fluffy plush velvet flocking / hand-powder coverage!)
 *
 * Map 2 (`layer2Texture`, 128x128 RGBA):
 *   R = coat2         [0..1] (Secondary contrasting outer wax coat for Double-Layer Crispy Shell!)
 *   G = swirlMask     [0..1] (Player-stirred marble/nebula pigment intensity inside the body!)
 *   B = swirlRibbon   [0..1] (Organic directional swirl streak phase painted by wooden stir stick!)
 *   A = 255
 */
export class SurfaceStateMap {
  public readonly size = 192;
  public readonly data: Uint8Array;
  public readonly texture: THREE.DataTexture;

  public readonly layer2Size = 128;
  public readonly layer2Data: Uint8Array;
  public readonly layer2Texture: THREE.DataTexture;

  private readonly texelDirs: Float32Array;
  private readonly layer2Dirs: Float32Array;
  private dirty = true;
  private layer2Dirty = true;

  // Running summary metrics for UI progress, audio, and two-stage shell resistance
  // The second dip wets and heals the first coat. Save only the affected
  // texture on first use, never per frame. Swirl lives in a separate texture.
  private undercoat?: { data: Uint8Array; dry: number; crack: number };
  public averageCoat = 0;
  public averageCoat2 = 0;
  public averageDryness = 0;
  public averageCrack = 0;
  public averageFlock = 0;
  public averageSwirl = 0;

  constructor() {
    const n = this.size * this.size;
    this.data = new Uint8Array(n * 4);
    this.texelDirs = new Float32Array(n * 3);

    for (let py = 0; py < this.size; py++) {
      const v = (py + 0.5) / this.size;
      for (let px = 0; px < this.size; px++) {
        const u = (px + 0.5) / this.size;
        const [dx, dy, dz] = octUVToDir(u, v);
        const idx = (py * this.size + px) * 3;
        this.texelDirs[idx] = dx;
        this.texelDirs[idx + 1] = dy;
        this.texelDirs[idx + 2] = dz;
      }
    }

    this.texture = new THREE.DataTexture(this.data, this.size, this.size, THREE.RGBAFormat);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;

    const n2 = this.layer2Size * this.layer2Size;
    this.layer2Data = new Uint8Array(n2 * 4);
    this.layer2Dirs = new Float32Array(n2 * 3);
    for (let py = 0; py < this.layer2Size; py++) {
      const v = (py + 0.5) / this.layer2Size;
      for (let px = 0; px < this.layer2Size; px++) {
        const u = (px + 0.5) / this.layer2Size;
        const [dx, dy, dz] = octUVToDir(u, v);
        const idx = (py * this.layer2Size + px) * 3;
        this.layer2Dirs[idx] = dx;
        this.layer2Dirs[idx + 1] = dy;
        this.layer2Dirs[idx + 2] = dz;
        this.layer2Data[(py * this.layer2Size + px) * 4 + 3] = 255;
      }
    }

    this.layer2Texture = new THREE.DataTexture(
      this.layer2Data,
      this.layer2Size,
      this.layer2Size,
      THREE.RGBAFormat,
    );
    this.layer2Texture.minFilter = THREE.LinearFilter;
    this.layer2Texture.magFilter = THREE.LinearFilter;
    this.layer2Texture.wrapS = THREE.ClampToEdgeWrapping;
    this.layer2Texture.wrapT = THREE.ClampToEdgeWrapping;
    this.layer2Texture.colorSpace = THREE.NoColorSpace;
    this.layer2Texture.needsUpdate = true;
  }

  public reset(): void {
    this.undercoat = undefined;
    this.data.fill(0);
    const n2 = this.layer2Size * this.layer2Size;
    for (let i = 0; i < n2; i++) {
      const o = i * 4;
      this.layer2Data[o] = 0;
      this.layer2Data[o + 1] = 0;
      this.layer2Data[o + 2] = 0;
      this.layer2Data[o + 3] = 255;
    }
    this.averageCoat = 0;
    this.averageCoat2 = 0;
    this.averageDryness = 0;
    this.averageCrack = 0;
    this.averageFlock = 0;
    this.averageSwirl = 0;
    this.dirty = true;
    this.layer2Dirty = true;
    this.commitIfDirty();
  }

  /** Replay the same finished piece without changing the pigments, flock or coats. */
  public repairCracks(): void {
    for (let i = 2; i < this.data.length; i += 4) this.data[i] = 0;
    this.averageCrack = 0;
    this.dirty = true;
    this.commitIfDirty();
  }

  /** Clear only wax coats (e.g. when switching finish route to bare or flock cleanly) */
  public clearWaxCoats(): void {
    this.undercoat = undefined;
    const n = this.size * this.size;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      this.data[o] = 0;
      this.data[o + 1] = 0;
      this.data[o + 2] = 0;
    }
    const n2 = this.layer2Size * this.layer2Size;
    for (let i = 0; i < n2; i++) {
      this.layer2Data[i * 4] = 0;
    }
    this.averageCoat = 0;
    this.averageCoat2 = 0;
    this.averageDryness = 0;
    this.averageCrack = 0;
    this.dirty = true;
    this.layer2Dirty = true;
    this.commitIfDirty();
  }

  /** Paint organic marble/nebula pigment swirls inside the silicone body as player stirs! */
  public applySwirl(
    centerDir: THREE.Vector3,
    angularCosRadius: number,
    amount: number,
    phase = 0.5,
  ): number {
    const n2 = this.layer2Size * this.layer2Size;
    const tx = centerDir.x;
    const ty = centerDir.y;
    const tz = centerDir.z;
    let swirlSum = 0;
    let added = 0;

    for (let i = 0; i < n2; i++) {
      const dx = this.layer2Dirs[i * 3];
      const dy = this.layer2Dirs[i * 3 + 1];
      const dz = this.layer2Dirs[i * 3 + 2];
      const offset = i * 4;
      let cur = this.layer2Data[offset + 1] / 255;

      const dot = dx * tx + dy * ty + dz * tz;
      if (dot >= angularCosRadius) {
        const falloff = (dot - angularCosRadius) / Math.max(0.001, 1 - angularCosRadius);
        const smooth = falloff * falloff * (3 - 2 * falloff);
        // Ribbon wave modulation creates painterly hand-stirred marble bands instead of a flat blob!
        const ribbon = 0.52 + 0.48 * Math.sin((dx * 7.5 - dz * 6.5) + phase * 6.2831);
        const next = Math.min(1, cur + amount * smooth * (0.45 + 0.55 * ribbon));
        if (next > cur) {
          added += next - cur;
          cur = next;
          this.layer2Data[offset + 1] = Math.round(cur * 255);
          this.layer2Data[offset + 2] = Math.round(ribbon * 255);
        }
      }
      swirlSum += cur;
    }

    this.averageSwirl = swirlSum / n2;
    if (added > 0) this.layer2Dirty = true;
    return added / n2;
  }

  /** Seed natural hand-stirred marble pigment swirls (for instant showcase or shelf restore) */
  public fillSwirlPreset(intensity = 0.72): void {
    const n2 = this.layer2Size * this.layer2Size;
    let sum = 0;
    for (let i = 0; i < n2; i++) {
      const dx = this.layer2Dirs[i * 3];
      const dy = this.layer2Dirs[i * 3 + 1];
      const dz = this.layer2Dirs[i * 3 + 2];
      const wave =
        0.5 +
        0.34 * Math.sin(dx * 5.6 + dy * 4.2 + Math.sin(dz * 4.5) * 1.6) +
        0.16 * Math.cos(dz * 7.2 - dx * 3.8);
      const val = Math.max(0, Math.min(1, wave * intensity));
      const o = i * 4;
      this.layer2Data[o + 1] = Math.round(val * 255);
      this.layer2Data[o + 2] = Math.round(Math.max(0, Math.min(1, wave)) * 255);
      sum += val;
    }
    this.averageSwirl = sum / n2;
    this.layer2Dirty = true;
    this.commitIfDirty();
  }

  /**
   * Apply Primary Dip wax coverage organically from bottom upward (with wavy liquid meniscus).
   */
  public applyDip(submergeLevel: number, addRate: number, time: number): number {
    const n = this.size * this.size;
    let coatSum = 0;
    let added = 0;

    for (let i = 0; i < n; i++) {
      const dx = this.texelDirs[i * 3];
      const dy = this.texelDirs[i * 3 + 1];
      const dz = this.texelDirs[i * 3 + 2];

      const ripple =
        0.055 * Math.sin(dx * 5.2 + time * 2.1) + 0.045 * Math.cos(dz * 6.0 - time * 1.7);
      const localLevel = submergeLevel + ripple;

      const offset = i * 4;
      let coat = this.data[offset] / 255;

      if (dy <= localLevel) {
        const depth = Math.min(1, (localLevel - dy) * 3.4 + 0.25);
        const nextCoat = Math.min(1, coat + addRate * depth);
        if (nextCoat > coat) {
          added += nextCoat - coat;
          coat = nextCoat;
          this.data[offset] = Math.round(coat * 255);
          const dry = this.data[offset + 1] / 255;
          if (dry > 0) {
            this.data[offset + 1] = Math.round(Math.max(0, dry - addRate * 0.65) * 255);
          }
          const crack = this.data[offset + 2] / 255;
          if (crack > 0) {
            this.data[offset + 2] = Math.round(Math.max(0, crack - addRate * 1.2) * 255);
          }
        }
      }
      coatSum += coat;
    }

    this.averageCoat = coatSum / n;
    if (added > 0) this.dirty = true;
    return added / n;
  }

  /**
   * Apply Secondary Contrasting Outer Wax Coat (Double-Layer Crispy Shell!) over cured Layer 1!
   */
  public beginSecondCoat(): void {
    this.undercoat = { data: this.data.slice(), dry: this.averageDryness, crack: this.averageCrack };
  }

  public removeSecondCoat(): void {
    // Old shelf entries only record coverage, not the original dry map.
    if (this.undercoat) {
      this.data.set(this.undercoat.data);
      this.averageDryness = this.undercoat.dry;
      this.averageCrack = this.undercoat.crack;
      this.undercoat = undefined;
    } else {
      for (let i = 0; i < this.data.length; i += 4) {
        this.data[i + 1] = this.data[i] ? 255 : 0;
        this.data[i + 2] = 0;
      }
      this.averageDryness = this.averageCoat > 0 ? 1 : 0;
      this.averageCrack = 0;
    }
    for (let i = 0; i < this.layer2Data.length; i += 4) this.layer2Data[i] = 0;
    this.averageCoat2 = 0;
    this.layer2Dirty = this.dirty = true;
    this.commitIfDirty();
  }

  public applyDipLayer2(submergeLevel: number, addRate: number, time: number): number {
    const n2 = this.layer2Size * this.layer2Size;
    let coat2Sum = 0;
    let added = 0;

    for (let i = 0; i < n2; i++) {
      const dx = this.layer2Dirs[i * 3];
      const dy = this.layer2Dirs[i * 3 + 1];
      const dz = this.layer2Dirs[i * 3 + 2];

      const ripple =
        0.055 * Math.sin(dx * 5.6 + time * 2.3) + 0.045 * Math.cos(dz * 5.8 - time * 1.9);
      const localLevel = submergeLevel + ripple;

      const offset = i * 4;
      let c2 = this.layer2Data[offset] / 255;

      if (dy <= localLevel) {
        const depth = Math.min(1, (localLevel - dy) * 3.4 + 0.28);
        const next = Math.min(1, c2 + addRate * depth);
        if (next > c2) {
          added += next - c2;
          c2 = next;
          this.layer2Data[offset] = Math.round(c2 * 255);
        }
      }
      coat2Sum += c2;
    }

    // Fresh Layer 2 wax starts glossy wet & heals prior micro-cracks so player can blow-dry it crisp!
    if (added > 0) {
      const n = this.size * this.size;
      let drySum = 0;
      let coated = 0;
      for (let i = 0; i < n; i++) {
        const dy = this.texelDirs[i * 3 + 1];
        const o = i * 4;
        if (this.data[o] < 16) continue;
        coated++;
        let dry = this.data[o + 1] / 255;
        if (dy <= submergeLevel + 0.08) {
          dry = Math.max(0.18, dry - addRate * 0.55);
          this.data[o + 1] = Math.round(dry * 255);
          this.data[o + 2] = Math.round(Math.max(0, this.data[o + 2] / 255 - addRate * 1.2) * 255);
        }
        drySum += dry;
      }
      this.averageDryness = coated > 0 ? drySum / coated : 0;
      this.dirty = true;
      this.layer2Dirty = true;
    }

    this.averageCoat2 = coat2Sum / n2;
    return added / n2;
  }

  /**
   * Hairdryer airflow dries the glaze across the target direction cone (plus warm ambient airflow).
   */
  public applyDry(targetDir: THREE.Vector3, amount: number): number {
    const n = this.size * this.size;
    const tx = targetDir.x;
    const ty = targetDir.y;
    const tz = targetDir.z;
    let drySum = 0;
    let coatedCount = 0;
    let deltaDry = 0;

    for (let i = 0; i < n; i++) {
      const offset = i * 4;
      const coat = this.data[offset] / 255;
      if (coat < 0.05) continue;
      coatedCount++;

      const dx = this.texelDirs[i * 3];
      const dy = this.texelDirs[i * 3 + 1];
      const dz = this.texelDirs[i * 3 + 2];
      const dot = dx * tx + dy * ty + dz * tz;
      const cone = 0.38 + 0.62 * Math.max(0, Math.min(1, (dot + 0.35) / 1.35));

      const dry = this.data[offset + 1] / 255;
      const nextDry = Math.min(1, dry + amount * cone);
      if (nextDry > dry) {
        deltaDry += nextDry - dry;
        this.data[offset + 1] = Math.round(nextDry * 255);
      }
      drySum += nextDry;
    }

    this.averageDryness = coatedCount > 0 ? drySum / coatedCount : 0;
    if (deltaDry > 0) this.dirty = true;
    return coatedCount > 0 ? deltaDry / coatedCount : 0;
  }

  /**
   * Paint plush fuzzy velvet flocking / hand-powder onto the squishy surface at normalized rest direction.
   */
  public applyFlock(centerDir: THREE.Vector3, angularCosRadius: number, amount: number): number {
    const n = this.size * this.size;
    const tx = centerDir.x;
    const ty = centerDir.y;
    const tz = centerDir.z;
    let flockSum = 0;
    let added = 0;

    for (let i = 0; i < n; i++) {
      const dx = this.texelDirs[i * 3];
      const dy = this.texelDirs[i * 3 + 1];
      const dz = this.texelDirs[i * 3 + 2];
      const offset = i * 4 + 3;
      let cur = this.data[offset] / 255;

      const dot = dx * tx + dy * ty + dz * tz;
      if (dot >= angularCosRadius) {
        const falloff = (dot - angularCosRadius) / Math.max(0.001, 1 - angularCosRadius);
        const smooth = falloff * falloff * (3 - 2 * falloff);
        const next = Math.min(1, cur + amount * smooth);
        if (next > cur) {
          added += next - cur;
          cur = next;
          this.data[offset] = Math.round(cur * 255);
        }
      }
      flockSum += cur;
    }

    this.averageFlock = flockSum / n;
    if (added > 0) this.dirty = true;
    return added / n;
  }

  /** Back-compat alias for applyFlock */
  public applyPowder(centerDir: THREE.Vector3, angularCosRadius: number, amount: number): void {
    this.applyFlock(centerDir, angularCosRadius, amount);
  }

  /**
   * Apply mechanical stress/crack damage around `centerDir`.
   * Returns newly fractured crisp area (drives real-time ASMR crack grains + 3D shard bursting!).
   */
  public applyCrackStress(
    centerDir: THREE.Vector3,
    angularCosRadius: number,
    amount: number,
    brittleness = 1.0,
  ): { deltaCrack: number; newlyShatteredRatio: number } {
    const n = this.size * this.size;
    const tx = centerDir.x;
    const ty = centerDir.y;
    const tz = centerDir.z;

    let deltaCrack = 0;
    let newlyShattered = 0;
    let crackSum = 0;
    let coatedCount = 0;

    for (let i = 0; i < n; i++) {
      const offset = i * 4;
      const coat = this.data[offset] / 255;
      if (coat < 0.08) continue;
      coatedCount++;

      const curCrack = this.data[offset + 2] / 255;
      const dry = this.data[offset + 1] / 255;
      const crispFactor = 0.16 + 0.84 * dry * brittleness;

      const dx = this.texelDirs[i * 3];
      const dy = this.texelDirs[i * 3 + 1];
      const dz = this.texelDirs[i * 3 + 2];
      const dot = dx * tx + dy * ty + dz * tz;

      if (dot >= angularCosRadius && curCrack < 1) {
        const falloff = (dot - angularCosRadius) / Math.max(0.001, 1 - angularCosRadius);
        const smooth = Math.pow(falloff, 1.35);
        const add = amount * smooth * crispFactor;
        const nextCrack = Math.min(1, curCrack + add);
        if (nextCrack > curCrack) {
          deltaCrack += nextCrack - curCrack;
          if (curCrack < 0.45 && nextCrack >= 0.45) newlyShattered++;
          if (curCrack < 0.78 && nextCrack >= 0.78) newlyShattered++;
          this.data[offset + 2] = Math.round(nextCrack * 255);
          // Rubbing/cracking gently sheds excess loose powder on top of broken wax
          const pow = this.data[offset + 3];
          if (pow > 0) {
            this.data[offset + 3] = Math.max(0, Math.round(pow * (1 - add * 0.25)));
          }
        }
        crackSum += nextCrack;
      } else {
        crackSum += curCrack;
      }
    }

    this.averageCrack = coatedCount > 0 ? crackSum / coatedCount : 0;
    if (deltaCrack > 0) this.dirty = true;
    return {
      deltaCrack: coatedCount > 0 ? deltaCrack / coatedCount : 0,
      newlyShatteredRatio: coatedCount > 0 ? newlyShattered / coatedCount : 0,
    };
  }

  /** Sample exact local surface state at normalized rest direction */
  public sampleAtDir(dir: THREE.Vector3): {
    coat: number;
    coat2: number;
    dry: number;
    crack: number;
    powder: number;
    flock: number;
    swirl: number;
  } {
    const [u, v] = dirToOctUV(dir.x, dir.y, dir.z);
    const px = Math.min(this.size - 1, Math.max(0, Math.floor(u * this.size)));
    const py = Math.min(this.size - 1, Math.max(0, Math.floor(v * this.size)));
    const offset = (py * this.size + px) * 4;

    const px2 = Math.min(this.layer2Size - 1, Math.max(0, Math.floor(u * this.layer2Size)));
    const py2 = Math.min(this.layer2Size - 1, Math.max(0, Math.floor(v * this.layer2Size)));
    const offset2 = (py2 * this.layer2Size + px2) * 4;

    const flock = this.data[offset + 3] / 255;
    return {
      coat: this.data[offset] / 255,
      coat2: this.layer2Data[offset2] / 255,
      dry: this.data[offset + 1] / 255,
      crack: this.data[offset + 2] / 255,
      powder: flock,
      flock,
      swirl: this.layer2Data[offset2 + 1] / 255,
    };
  }

  /** Quickly preset a single-layer coated & dried crust */
  public fillCoatedAndDried(coat = 0.96, dry = 0.95): void {
    const n = this.size * this.size;
    const cByte = Math.round(coat * 255);
    const dByte = Math.round(dry * 255);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      this.data[o] = cByte;
      this.data[o + 1] = dByte;
      this.data[o + 2] = 0;
      this.data[o + 3] = 0;
    }
    this.averageCoat = coat;
    this.averageDryness = dry;
    this.averageCrack = 0;
    this.averageFlock = 0;
    this.dirty = true;
    this.commitIfDirty();
  }

  /** Preset a double-layer contrast crispy wax crust (Layer 1 inner + Layer 2 outer contrast!) */
  public fillDoubleCoatAndDried(coat1 = 0.98, coat2 = 0.95, dry = 0.96): void {
    this.fillCoatedAndDried(coat1, dry);
    const n2 = this.layer2Size * this.layer2Size;
    const c2Byte = Math.round(coat2 * 255);
    for (let i = 0; i < n2; i++) {
      this.layer2Data[i * 4] = c2Byte;
    }
    this.averageCoat2 = coat2;
    this.layer2Dirty = true;
    this.commitIfDirty();
  }

  /** Preset plush velvet flocking all over the squishy */
  public fillFlocked(amount = 0.92): void {
    const n = this.size * this.size;
    const fByte = Math.round(amount * 255);
    for (let i = 0; i < n; i++) {
      this.data[i * 4 + 3] = fByte;
    }
    this.averageFlock = amount;
    this.dirty = true;
    this.commitIfDirty();
  }

  public commitIfDirty(): void {
    if (this.dirty) {
      this.texture.needsUpdate = true;
      this.dirty = false;
    }
    if (this.layer2Dirty) {
      this.layer2Texture.needsUpdate = true;
      this.layer2Dirty = false;
    }
  }

  public dispose(): void {
    this.texture.dispose();
    this.layer2Texture.dispose();
  }
}
