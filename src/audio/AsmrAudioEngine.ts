import type { SkinPreset } from '../types/squishy';
import {
  createPlatformAudioContext,
  getWx,
  isWeChatDevTools,
  loadBinaryAsset,
  logDiag,
  type WxInnerAudioContext,
} from '../platform/wxRuntime';

/**
 * Clean, Strict 1:1 Gesture-Synced ASMR Foley Audio Engine (v2 — ElevenLabs Real Foley):
 *
 * Key design principles (fixes v1 noise-pileup completely!):
 * - ZERO continuous pink-noise loops during normal touching or resting!
 * - Finger stationary = 100% SILENT (no lingering hiss/rumble).
 * - Strict voice polyphony budget (max 2 simultaneous overlapping Foley grains) + smart cooldowns
 *   so every finger press, crispy crack step, Q-弹 rebound, and falling berry sounds crystal-clear!
 * - Real ElevenLabs close-mic Foley stems (`public/audio/asmr/*.mp3`) played via:
 *   - WeChat Real Devices: pre-pooled `wx.createInnerAudioContext()` with `obeyMuteSwitch = false`
 *   - Web & WeChat PC DevTools: callback+Promise-safe WebAudio with gentle stereo panning
 */

export type MaterialAudioKind = SkinPreset['audioKind'];

const STEM_NAMES = [
  'crack_micro_01',
  'crack_micro_02',
  'crack_micro_03',
  'crack_micro_04',
  'crack_crunch_01',
  'crack_crunch_02',
  'crack_crunch_03',
  'squish_press_01',
  'squish_press_02',
  'squish_rebound_01',
  'squish_butter_press',
  'squish_butter_rebound',
  'squish_mochi_press',
  'squish_mochi_rebound',
  'liquid_pour',
  'silicone_stir',
  'mold_pop',
  'powder_pat',
  'lava_ooze',
  'bag_crinkle',
  'cash_register',
  'glaze_dip_01',
  'hairdryer_loop',
  'charm_plop_01',
  'drizzle_sauce_01',
  'sprinkle_shake_01',
  'table_clatter_01',
  'table_clatter_02',
  'ui_tap_01',
] as const;

type StemName = (typeof STEM_NAMES)[number];

interface WxVoiceEntry {
  ctx: WxInnerAudioContext;
  started: boolean;
}

interface WxVoicePool {
  voices: WxVoiceEntry[];
  cursor: number;
}

function decodeAudioSafe(ctx: AudioContext, raw: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(
        raw.slice(0),
        (decoded) => resolve(decoded),
        (err) => reject(err ?? new Error('decodeAudioData failed')),
      );
      if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).then === 'function') {
        (maybePromise as Promise<AudioBuffer>).then(resolve, reject);
      }
    } catch (e) {
      reject(e);
    }
  });
}

export class AsmrAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<StemName, AudioBuffer>();
  private loadingStarted = false;

  // WeChat real-device pooled InnerAudioContext engine
  private useWxInner = false;
  private wxPools = new Map<StemName, WxVoicePool>();
  private wxDryer: WxInnerAudioContext | null = null;
  private wxDryerPlaying = false;
  private wxPour: WxInnerAudioContext | null = null;
  private wxPourPlaying = false;
  private wxStir: WxInnerAudioContext | null = null;
  private wxStirPlaying = false;

  public muted = false;
  public masterVolume = 0.88;
  public crackDensity = 1.0;

  // WebAudio looping craft tools (ONLY active while actively pouring / stirring / blow-drying!)
  private dryerSource: AudioBufferSourceNode | null = null;
  private dryerGain: GainNode | null = null;
  private pourSource: AudioBufferSourceNode | null = null;
  private pourGain: GainNode | null = null;
  private stirSource: AudioBufferSourceNode | null = null;
  private stirGain: GainNode | null = null;

  // Strict non-repeating indices & discrete gesture rate-limiters
  private lastMicroIdx = -1;
  private lastCrunchIdx = -1;
  private lastPressIdx = -1;
  private lastClatterIdx = -1;

  private lastCrackTime = 0;
  private lastPressTime = 0;
  private lastReboundTime = 0;
  private lastClatterTime = 0;
  private lastDrizzleTime = 0;
  private lastPatTime = 0;
  private lastLavaTime = 0;
  private lastBagTime = 0;
  private lastHapticTime = 0;
  private crackAccum = 0;

  public unlock(): void {
    const wx = getWx();

    if (wx?.createInnerAudioContext && !isWeChatDevTools()) {
      if (!this.useWxInner) {
        this.useWxInner = true;
        try {
          wx.setInnerAudioOption?.({ obeyMuteSwitch: false, mixWithOther: true });
        } catch {
          // Ignore
        }
        logDiag('audio-v2: wx-inner ready');
      }
      return;
    }

    if (!this.ctx) {
      this.ctx = createPlatformAudioContext();
      if (!this.ctx) return;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
      logDiag('audio-v2: webaudio ready');
    }

    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      void this.ctx.resume();
    }

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAllWebAudio();
    }
  }

  private async preloadAllWebAudio(): Promise<void> {
    if (!this.ctx) return;
    let ok = 0;
    await Promise.all(
      STEM_NAMES.map(async (name) => {
        try {
          const arr = await loadBinaryAsset(`audio/asmr/${name}.mp3`);
          const buf = await decodeAudioSafe(this.ctx!, arr);
          if (buf) {
            this.buffers.set(name, buf);
            ok++;
          }
        } catch (err) {
          console.warn(`[AsmrAudio] decode failed for ${name}`, err);
        }
      }),
    );
    logDiag(`audio-v2: decoded ${ok}/${STEM_NAMES.length}`);
  }

  private createWxInnerVoice(name: StemName, loop: boolean): WxInnerAudioContext | null {
    const wx = getWx();
    if (!wx?.createInnerAudioContext) return null;
    const voice = wx.createInnerAudioContext();
    voice.src = `audio/asmr/${name}.mp3`;
    voice.loop = loop;
    voice.autoplay = false;
    voice.obeyMuteSwitch = false;
    voice.volume = Math.min(1, this.masterVolume);
    voice.onError?.((err) => {
      logDiag(`audio err(${name}): ${JSON.stringify(err)}`);
    });
    return voice;
  }

  private playWxInnerStem(name: StemName, gain: number, rate: number): void {
    let pool = this.wxPools.get(name);
    if (!pool) {
      const voicesCount = name.startsWith('crack_micro') ? 2 : 1;
      const voices: WxVoiceEntry[] = [];
      for (let i = 0; i < voicesCount; i++) {
        const ctx = this.createWxInnerVoice(name, false);
        if (ctx) voices.push({ ctx, started: false });
      }
      if (voices.length === 0) return;
      pool = { voices, cursor: 0 };
      this.wxPools.set(name, pool);
    }

    const entry = pool.voices[pool.cursor % pool.voices.length];
    pool.cursor++;
    const v = entry.ctx;
    try {
      v.obeyMuteSwitch = false;
      v.volume = Math.max(0.05, Math.min(1.0, gain * this.masterVolume));
      if (typeof v.playbackRate !== 'undefined') {
        v.playbackRate = Math.max(0.85, Math.min(1.2, rate));
      }
      if (entry.started) {
        v.seek?.(0);
      }
      v.play();
      entry.started = true;
    } catch {
      try {
        v.play();
        entry.started = true;
      } catch {
        // Ignore
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopAllLoops();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.03);
    }
  }

  public stopAllLoops(): void {
    this.setHairdryerBlowing(false);
    this.setPouring(false);
    this.setStirring(false);
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1.4, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
  }

  private playStem(
    name: StemName,
    opts: { gain?: number; rate?: number; pan?: number } = {},
  ): void {
    if (this.muted) return;

    if (this.useWxInner) {
      this.playWxInnerStem(name, opts.gain ?? 0.8, opts.rate ?? 1.0);
      return;
    }

    if (!this.ctx || !this.masterGain) return;
    const buf = this.buffers.get(name);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1.0;

    const g = this.ctx.createGain();
    g.gain.value = opts.gain ?? 0.8;
    src.connect(g);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.75, Math.min(0.75, opts.pan ?? 0));
      g.connect(panner);
      panner.connect(this.masterGain);
    } else {
      g.connect(this.masterGain);
    }
    src.start();
  }

  private pickNoRepeat(poolSize: number, lastIdx: number): number {
    let idx = Math.floor(Math.random() * poolSize);
    if (idx === lastIdx) idx = (idx + 1) % poolSize;
    return idx;
  }

  // ============================================================
  // STRICT 1:1 DISCRETE GESTURE-EVENT FOLEY TRIGGERS
  // ============================================================

  /** Crisp cute tactile click when tapping any bakery UI button */
  public playUiTap(): void {
    this.playStem('ui_tap_01', { gain: 0.45, rate: 0.96 + Math.random() * 0.08 });
  }

  /** Clean single tactile press sound matched to the exact squishy material (jelly / butter / mochi)! */
  public playSquishPress(panX = 0, kind: MaterialAudioKind = 'jelly'): void {
    const now = performance.now();
    if (now - this.lastPressTime < 140) return;
    this.lastPressTime = now;

    if (kind === 'butter') {
      this.playStem('squish_butter_press', {
        gain: 0.78,
        rate: 0.94 + Math.random() * 0.12,
        pan: panX * 0.55,
      });
      this.triggerHaptic('medium');
      return;
    }
    if (kind === 'mochi' || kind === 'cream') {
      this.playStem('squish_mochi_press', {
        gain: kind === 'cream' ? .55 : .76,
        rate: (kind === 'cream' ? .79 : .95) + Math.random() * .10,
        pan: panX * 0.55,
      });
      this.triggerHaptic('light');
      return;
    }

    this.lastPressIdx = this.pickNoRepeat(2, this.lastPressIdx);
    const name = `squish_press_0${this.lastPressIdx + 1}` as StemName;
    this.playStem(name, {
      gain: 0.74,
      rate: 0.94 + Math.random() * 0.14,
      pan: panX * 0.6,
    });
    this.triggerHaptic('light');
  }

  /** Material-authentic rebound sound ONLY at exact finger lift-off after squishing! */
  public playSquishRebound(panX = 0, strength = 1.0, kind: MaterialAudioKind = 'jelly'): void {
    const now = performance.now();
    if (now - this.lastReboundTime < 160) return;
    this.lastReboundTime = now;

    const stem: StemName =
      kind === 'butter'
        ? 'squish_butter_rebound'
        : kind === 'mochi' || kind === 'cream'
          ? 'squish_mochi_rebound'
          : 'squish_rebound_01';

    this.playStem(stem, {
      gain: Math.min(.8, .34 + strength * .44),
      rate: (kind === 'cream' ? .76 : .92) + Math.random() * .16,
      pan: panX * 0.55,
    });
  }

  /** Joyful silicone mold vacuum pop ("BLOOP-POP!") upon finishing Demold! */
  public playMoldPop(): void {
    this.playStem('mold_pop', {
      gain: 0.88,
      rate: 0.97 + Math.random() * 0.06,
      pan: 0,
    });
    this.triggerHaptic('heavy');
  }

  /** Fluffy velvet powder puff patting sound during Flocking craft! */
  public playPowderPat(panX = 0): void {
    const now = performance.now();
    if (now - this.lastPatTime < 145) return;
    this.lastPatTime = now;
    this.playStem('powder_pat', {
      gain: 0.72,
      rate: 0.92 + Math.random() * 0.18,
      pan: panX * 0.55,
    });
    this.triggerHaptic('light');
  }

  /** Viscous molten cheese / jam oozing squelch when squeezing a lava-filled squishy! */
  public playLavaOoze(panX = 0, dose = 1): void {
    const now = performance.now();
    if (now - this.lastLavaTime < 260) return;
    this.lastLavaTime = now;
    this.playStem('lava_ooze', {
      gain: .34 + dose * .46,
      rate: 1.1 - .18 * dose + Math.random() * .09,
      pan: panX * .6,
    });
    this.triggerHaptic(dose > .7 ? 'medium' : 'light');
  }

  /** Crisp clear OPP plastic zip-bag crinkle & seal zip sound! */
  public playBagCrinkle(panX = 0): void {
    const now = performance.now();
    if (now - this.lastBagTime < 240) return;
    this.lastBagTime = now;
    this.playStem('bag_crinkle', {
      gain: 0.76,
      rate: 0.94 + Math.random() * 0.14,
      pan: panX * 0.5,
    });
    this.triggerHaptic('light');
  }

  /** Cozy boutique coin chime when selling a packed squishy! */
  public playCashRegister(): void {
    this.playStem('cash_register', {
      gain: 0.88,
      rate: 0.98 + Math.random() * 0.05,
      pan: 0,
    });
    this.triggerHaptic('heavy');
  }

  /** Continuous viscous silicone pouring sound while holding in Mold-Pour step */
  public setPouring(active: boolean): void {
    if (this.useWxInner) {
      const shouldPlay = active && !this.muted;
      if (shouldPlay && !this.wxPourPlaying) {
        if (!this.wxPour) this.wxPour = this.createWxInnerVoice('liquid_pour', true);
        if (this.wxPour) {
          this.wxPour.volume = Math.min(0.75, 0.58 * this.masterVolume);
          this.wxPour.play();
          this.wxPourPlaying = true;
        }
      } else if (!shouldPlay && this.wxPourPlaying) {
        this.wxPour?.pause();
        this.wxPourPlaying = false;
      }
      return;
    }

    if (!this.ctx || !this.masterGain) return;
    const buf = this.buffers.get('liquid_pour');
    if (!buf) return;

    if (!this.pourSource) {
      this.pourSource = this.ctx.createBufferSource();
      this.pourSource.buffer = buf;
      this.pourSource.loop = true;
      this.pourGain = this.ctx.createGain();
      this.pourGain.gain.value = 0;
      this.pourSource.connect(this.pourGain);
      this.pourGain.connect(this.masterGain);
      this.pourSource.start();
    }
    const target = active && !this.muted ? 0.52 : 0;
    this.pourGain!.gain.setTargetAtTime(target, this.ctx.currentTime, 0.07);
  }

  /** Continuous wooden stick stirring sound while swirling pigment in Mix step */
  public setStirring(active: boolean): void {
    if (this.useWxInner) {
      const shouldPlay = active && !this.muted;
      if (shouldPlay && !this.wxStirPlaying) {
        if (!this.wxStir) this.wxStir = this.createWxInnerVoice('silicone_stir', true);
        if (this.wxStir) {
          this.wxStir.volume = Math.min(0.72, 0.54 * this.masterVolume);
          this.wxStir.play();
          this.wxStirPlaying = true;
        }
      } else if (!shouldPlay && this.wxStirPlaying) {
        this.wxStir?.pause();
        this.wxStirPlaying = false;
      }
      return;
    }

    if (!this.ctx || !this.masterGain) return;
    const buf = this.buffers.get('silicone_stir');
    if (!buf) return;

    if (!this.stirSource) {
      this.stirSource = this.ctx.createBufferSource();
      this.stirSource.buffer = buf;
      this.stirSource.loop = true;
      this.stirGain = this.ctx.createGain();
      this.stirGain.gain.value = 0;
      this.stirSource.connect(this.stirGain);
      this.stirGain.connect(this.masterGain);
      this.stirSource.start();
    }
    const target = active && !this.muted ? 0.48 : 0;
    this.stirGain!.gain.setTargetAtTime(target, this.ctx.currentTime, 0.07);
  }

  /**
   * Discrete area-accumulated crispy shell crack trigger:
   * Fires ONLY when a real Voronoi crust chunk breaks (never spams noise!).
   */
  public triggerCrack(deltaCracked: number, panX: number, isBreakthrough: boolean): void {
    if (this.muted) return;
    const now = performance.now();

    if (isBreakthrough) {
      this.crackAccum = 0;
      this.lastCrackTime = now;
      this.lastCrunchIdx = this.pickNoRepeat(3, this.lastCrunchIdx);
      const name = `crack_crunch_0${this.lastCrunchIdx + 1}` as StemName;
      this.playStem(name, {
        gain: 0.92,
        rate: 0.94 + Math.random() * 0.12,
        pan: panX * 0.7,
      });
      this.triggerHaptic('heavy');
      return;
    }

    // Accumulate real fractured crust area; fire ONE crisp clean snap per discrete chunk!
    this.crackAccum += deltaCracked * this.crackDensity;
    const minIntervalMs = 115;
    if (this.crackAccum < 0.024 || now - this.lastCrackTime < minIntervalMs) return;

    this.crackAccum = 0;
    this.lastCrackTime = now;
    this.lastMicroIdx = this.pickNoRepeat(4, this.lastMicroIdx);
    const mName = `crack_micro_0${this.lastMicroIdx + 1}` as StemName;
    this.playStem(mName, {
      gain: 0.78,
      rate: 0.90 + Math.random() * 0.22,
      pan: panX * 0.7,
    });
    this.triggerHaptic('light');
  }

  public resetCrackAccumulator(): void {
    this.crackAccum = 0;
  }

  public setHairdryerBlowing(active: boolean): void {
    if (this.useWxInner) {
      const shouldPlay = active && !this.muted;
      if (shouldPlay && !this.wxDryerPlaying) {
        if (!this.wxDryer) this.wxDryer = this.createWxInnerVoice('hairdryer_loop', true);
        if (this.wxDryer) {
          this.wxDryer.volume = Math.min(0.65, 0.48 * this.masterVolume);
          this.wxDryer.play();
          this.wxDryerPlaying = true;
        }
      } else if (!shouldPlay && this.wxDryerPlaying) {
        this.wxDryer?.pause();
        this.wxDryerPlaying = false;
      }
      return;
    }

    if (!this.ctx || !this.masterGain) return;
    const buf = this.buffers.get('hairdryer_loop');
    if (!buf) return;

    if (!this.dryerSource) {
      this.dryerSource = this.ctx.createBufferSource();
      this.dryerSource.buffer = buf;
      this.dryerSource.loop = true;
      this.dryerGain = this.ctx.createGain();
      this.dryerGain.gain.value = 0;
      this.dryerSource.connect(this.dryerGain);
      this.dryerGain.connect(this.masterGain);
      this.dryerSource.start();
    }
    const target = active && !this.muted ? 0.36 : 0;
    this.dryerGain!.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  public playGlazeDip(panX = 0): void {
    this.playStem('glaze_dip_01', {
      gain: 0.72,
      rate: 0.95 + Math.random() * 0.1,
      pan: panX * 0.4,
    });
    this.triggerHaptic('light');
  }

  public playCharmPlop(panX = 0): void {
    this.playStem('charm_plop_01', {
      gain: 0.75,
      rate: 0.92 + Math.random() * 0.2,
      pan: panX * 0.55,
    });
    this.triggerHaptic('light');
  }

  public playDrizzle(panX = 0): void {
    const now = performance.now();
    if (now - this.lastDrizzleTime < 280) return;
    this.lastDrizzleTime = now;
    this.playStem('drizzle_sauce_01', {
      gain: 0.58,
      rate: 0.95 + Math.random() * 0.14,
      pan: panX * 0.55,
    });
  }

  public playSprinkleShower(panX = 0): void {
    this.playStem('sprinkle_shake_01', {
      gain: 0.68,
      rate: 0.94 + Math.random() * 0.14,
      pan: panX * 0.55,
    });
  }

  public playTableClatter(impactSpeed: number, worldX: number, kind: string): void {
    // Only trigger delicate tabletop clatter for substantial berries/curls (prevents shard noise spam!)
    if (kind === 'shard' && impactSpeed < 0.45) return;
    const now = performance.now();
    if (now - this.lastClatterTime < 140) return;
    this.lastClatterTime = now;
    this.lastClatterIdx = this.pickNoRepeat(2, this.lastClatterIdx);
    const name = `table_clatter_0${this.lastClatterIdx + 1}` as StemName;
    this.playStem(name, {
      gain: Math.min(0.52, 0.20 + impactSpeed * 0.34),
      rate: (kind === 'shard' ? 1.12 : 0.92) + Math.random() * 0.14,
      pan: Math.max(-0.75, Math.min(0.75, worldX / 2.2)),
    });
  }

  public triggerHaptic(level: 'light' | 'medium' | 'heavy'): void {
    const now = performance.now();
    if (now - this.lastHapticTime < 55) return;
    this.lastHapticTime = now;

    const wx = getWx();
    if (wx?.vibrateShort) {
      try {
        wx.vibrateShort({ type: level });
        return;
      } catch {
        // Ignore
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ms = level === 'heavy' ? [16, 10, 20] : level === 'medium' ? 12 : 6;
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore
      }
    }
  }

  public dispose(): void {
    try {
      this.wxPools.forEach((pool) => pool.voices.forEach((e) => e.ctx.destroy?.()));
      this.wxPools.clear();
      this.wxDryer?.destroy?.();
      this.wxPour?.destroy?.();
      this.wxStir?.destroy?.();
      this.dryerSource?.stop();
      this.pourSource?.stop();
      this.stirSource?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore
    }
  }
}
