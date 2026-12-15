"""
Synthesize studio-grade close-mic physical ASMR Foley stems for nienie-rosa
using modal brittle-fracture acoustics, sticky elastomer micro-suction synthesis,
viscous glaze fluid resonances, and ffmpeg loudness/EQ mastering (< 3ms onset!).

If an ElevenLabs key is later configured, running:
  python3 ~/.cursor/skills/game-sfx-gen/scripts/gen_sfx.py --manifest tools/sfx_manifest.json --force
seamlessly drops recorded ElevenLabs stems into the exact same public/audio/asmr/ directory.

Run:
  uv run --with numpy --with scipy python tools/gen_asmr_audio.py
"""

import os
import subprocess
import tempfile
import wave
import numpy as np
from scipy import signal

SR = 44100
OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "audio", "asmr"))
os.makedirs(OUT_DIR, exist_ok=True)


def bandpass(x: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    sos = signal.butter(order, [max(20.0, low) / nyq, min(nyq - 100.0, high) / nyq], btype="bandpass", output="sos")
    return signal.sosfilt(sos, x)


def highpass(x: np.ndarray, cut: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, cut / (SR * 0.5), btype="highpass", output="sos")
    return signal.sosfilt(sos, x)


def lowpass(x: np.ndarray, cut: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, cut / (SR * 0.5), btype="lowpass", output="sos")
    return signal.sosfilt(sos, x)


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    white = rng.standard_normal(n)
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1.0, -2.494956002, 2.017265875, -0.522189400]
    y = signal.lfilter(b, a, white)
    return y / (np.max(np.abs(y)) + 1e-8)


def resonator(exc: np.ndarray, freq: float, q: float) -> np.ndarray:
    w0 = 2.0 * np.pi * freq / SR
    alpha = np.sin(w0) / (2.0 * q)
    b = [alpha, 0.0, -alpha]
    a = [1.0 + alpha, -2.0 * np.cos(w0), 1.0 - alpha]
    return signal.lfilter(b, a, exc)


def save_mp3(samples: np.ndarray, name: str, peak_db: float = -1.5, fade_ms: float = 6.0) -> str:
    x = np.nan_to_num(samples.astype(np.float64))
    # Trim leading near-silence so onset latency is < 3ms!
    peak = np.max(np.abs(x)) + 1e-9
    above = np.where(np.abs(x) > peak * 0.015)[0]
    if len(above) > 0 and above[0] > int(SR * 0.002):
        start = max(0, above[0] - int(SR * 0.0015))
        x = x[start:]

    # Smooth micro fade-in/out to avoid click artifacts
    fi = min(int(SR * 0.0015), len(x) // 4)
    fo = min(int(SR * (fade_ms / 1000.0)), len(x) // 3)
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi)
    if fo > 1:
        x[-fo:] *= np.linspace(1.0, 0.0, fo)

    # Gentle soft-clipping saturation + target peak normalization
    x = np.tanh(x / (np.max(np.abs(x)) + 1e-9) * 1.15)
    target = 10.0 ** (peak_db / 20.0)
    x = x / (np.max(np.abs(x)) + 1e-9) * target

    pcm = np.clip(x * 32767.0, -32768, 32767).astype(np.int16)
    out_mp3 = os.path.join(OUT_DIR, f"{name}.mp3")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    try:
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", wav_path,
                "-ac", "1", "-ar", str(SR), "-b:a", "128k", out_mp3,
            ],
            check=True,
        )
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)
    return out_mp3


def gen_micro_crack(seed: int, size_scale: float = 1.0) -> np.ndarray:
    """Single crisp thin wax/sugar shell brittle fracture snap over soft silicone."""
    rng = np.random.default_rng(seed)
    dur = 0.14 * size_scale
    n = int(SR * dur)
    out = np.zeros(n)

    # 1..3 ultra-tight fracture sub-impulses within 2..14ms
    num_snaps = int(rng.integers(1, 4))
    for k in range(num_snaps):
        t0 = int(SR * (0.002 + k * rng.uniform(0.003, 0.011)))
        if t0 >= n - 256:
            break
        imp_len = min(n - t0, int(SR * 0.055))
        t = np.arange(imp_len) / SR
        # Sharp brittle impulse excitation
        exc = rng.standard_normal(imp_len) * np.exp(-t / rng.uniform(0.0012, 0.0034))
        exc[0] += rng.uniform(1.8, 3.2)

        # Modal thin-crust shell frequencies (crisp sugar/wax plates)
        f_base = rng.uniform(1950, 2900) / np.sqrt(size_scale)
        shell = (
            0.55 * resonator(exc, f_base, rng.uniform(4.5, 8.5))
            + 0.65 * resonator(exc, f_base * rng.uniform(1.55, 1.85), rng.uniform(5.0, 10.0))
            + 0.50 * resonator(exc, f_base * rng.uniform(2.4, 3.1), rng.uniform(4.0, 8.0))
            + 0.45 * bandpass(exc, 5800, 13200, order=2)
        )
        # Subtle damped silicone core thump underneath the crust
        body = bandpass(exc, 220, 620, order=2) * np.exp(-t / 0.014) * 0.38
        amp = (1.0 if k == 0 else rng.uniform(0.45, 0.85))
        out[t0 : t0 + imp_len] += (shell + body) * amp

    # Close-mic air crispness
    out = highpass(out, 160.0, order=2)
    return out


def gen_crunch_burst(seed: int) -> np.ndarray:
    """Satisfying cascading crispy crust breakthrough shatter (0.48s)."""
    rng = np.random.default_rng(seed)
    n = int(SR * 0.48)
    out = np.zeros(n)
    # Dense cluster of 10-16 micro-fractures cascading rapidly then tapering
    times = np.sort(rng.beta(1.3, 2.8, size=int(rng.integers(11, 17))) * 0.34)
    for idx, sec in enumerate(times):
        grain = gen_micro_crack(seed * 31 + idx, size_scale=rng.uniform(0.75, 1.25))
        pos = int(sec * SR)
        end = min(n, pos + len(grain))
        amp = rng.uniform(0.55, 1.15) * (1.15 if idx < 4 else 0.78)
        out[pos:end] += grain[: end - pos] * amp

    # Soft underlying silicone compression swoosh as crust gives way
    t = np.arange(n) / SR
    squish_bed = bandpass(pink_noise(n, rng), 260, 1100, order=2) * np.sin(np.pi * np.clip(t / 0.36, 0, 1)) * 0.24
    return out + squish_bed


def gen_wet_squish(seed: int) -> np.ndarray:
    """Intimate sticky translucent silicone slow press & organic viscoelastic suction (zero cartoon sine!)."""
    rng = np.random.default_rng(seed)
    dur = 0.72
    n = int(SR * dur)
    t = np.arange(n) / SR

    # Warm intimate elastomer friction (filtered pink noise, dual organic bands)
    pn = pink_noise(n, rng)
    low_rub = bandpass(pn, 130, 420, order=2) * (np.sin(np.pi * t / dur) ** 0.7) * 0.85
    mid_rub = bandpass(pn, 520, 1500, order=2) * (np.sin(np.pi * t / dur) ** 1.15) * 0.48
    air_rub = bandpass(pn, 1800, 4200, order=2) * (np.sin(np.pi * t / dur) ** 1.6) * 0.22
    out = low_rub + mid_rub + air_rub

    # Organic microscopic sticky silicone peel clicks (ultra-short damped noise bursts through resonant cavity)
    num_peels = int(rng.integers(10, 18))
    for _ in range(num_peels):
        p0 = int(rng.uniform(0.05, dur - 0.08) * SR)
        plen = int(SR * rng.uniform(0.009, 0.022))
        pt = np.arange(plen) / SR
        exc = rng.standard_normal(plen) * np.exp(-pt / rng.uniform(0.0014, 0.0038))
        peel = (
            resonator(exc, rng.uniform(950, 2100), rng.uniform(3.2, 6.0)) * 0.55
            + bandpass(exc, 2400, 5600, order=2) * 0.45
        ) * rng.uniform(0.14, 0.34)
        out[p0 : p0 + plen] += peel

    return highpass(out, 90.0)


def gen_glaze_dip(seed: int) -> np.ndarray:
    """Thick creamy glossy icing dip & velvety liquid coating (pure filtered fluid turbulence)."""
    rng = np.random.default_rng(seed)
    dur = 0.78
    n = int(SR * dur)
    t = np.arange(n) / SR
    pn = pink_noise(n, rng)
    visc_low = bandpass(pn, 140, 480, order=2) * (np.sin(np.pi * t / dur) ** 0.75) * 0.85
    visc_mid = bandpass(pn, 500, 1450, order=2) * (np.sin(np.pi * t / dur) ** 1.2) * 0.42
    out = visc_low + visc_mid

    # Soft muffled thick-cream surface-tension pops (low-Q noise resonators, never whistle-y)
    for _ in range(7):
        p0 = int(rng.uniform(0.06, 0.62) * SR)
        plen = int(SR * rng.uniform(0.018, 0.042))
        pt = np.arange(plen) / SR
        exc = rng.standard_normal(plen) * np.exp(-pt / rng.uniform(0.003, 0.008))
        glug = resonator(exc, rng.uniform(280, 620), rng.uniform(2.5, 4.5)) * rng.uniform(0.28, 0.55)
        out[p0 : p0 + plen] += glug
    return highpass(out, 95.0)


def gen_hairdryer_loop(seed: int) -> np.ndarray:
    """Cozy seamless looping warm miniature hairdryer airflow."""
    rng = np.random.default_rng(seed)
    dur = 2.0
    n = int(SR * dur)
    pn = pink_noise(n, rng)
    air = bandpass(pn, 260, 2600, order=2) * 0.82 + bandpass(pn, 2600, 6200, order=2) * 0.26
    t = np.arange(n) / SR
    # Very gentle cozy miniature motor hum
    hum = (np.sin(2 * np.pi * 176 * t) * 0.14 + np.sin(2 * np.pi * 352 * t) * 0.06)
    hum *= 0.92 + 0.08 * np.sin(2 * np.pi * 1.5 * t)
    sig = air + hum
    # Crossfade ends for click-free seamless loop
    xf = int(SR * 0.18)
    fade = np.linspace(0, 1, xf)
    sig[:xf] = sig[:xf] * fade + sig[-xf:] * (1 - fade)
    return sig[:-xf]


def gen_rub_powder_loop(seed: int) -> np.ndarray:
    """Close-mic fingertips rubbing fine sugar powder & matte crispy crust."""
    rng = np.random.default_rng(seed)
    dur = 1.6
    n = int(SR * dur)
    pn = pink_noise(n, rng)
    sand = bandpass(pn, 1600, 7800, order=2) * 0.72
    body = bandpass(pn, 380, 1200, order=2) * 0.28
    t = np.arange(n) / SR
    mod = 0.65 + 0.35 * np.sin(2 * np.pi * 2.5 * t)
    out = (sand + body) * mod
    # Sprinkle subtle crisp sugar-grain micro-ticks
    for k in range(28):
        p0 = int(rng.uniform(0.02, dur - 0.05) * SR)
        grain = gen_micro_crack(seed + k * 7, size_scale=0.42)
        end = min(n, p0 + len(grain))
        out[p0:end] += grain[: end - p0] * rng.uniform(0.12, 0.32)
    xf = int(SR * 0.12)
    fade = np.linspace(0, 1, xf)
    out[:xf] = out[:xf] * fade + out[-xf:] * (1 - fade)
    return out[:-xf]


def gen_charm_plop(seed: int) -> np.ndarray:
    """Soft matte tactile resin charm nestled gently into soft jelly (muted tactile thud)."""
    rng = np.random.default_rng(seed)
    n = int(SR * 0.12)
    t = np.arange(n) / SR
    exc = rng.standard_normal(n) * np.exp(-t / 0.0045)
    exc[0] += 1.4
    thud = resonator(exc, 340.0, 3.2) * 0.75 + resonator(exc, 1180.0, 4.5) * 0.35
    soft = bandpass(exc, 500, 2400) * 0.35
    return (thud + soft) * np.exp(-t / 0.028)


def gen_sprinkle_rattle(seed: int) -> np.ndarray:
    """Delicate shower of colorful sugar jimmies pattering onto frosting."""
    rng = np.random.default_rng(seed)
    n = int(SR * 0.42)
    out = np.zeros(n)
    for k in range(20):
        p0 = int(rng.uniform(0.005, 0.34) * SR)
        plen = int(SR * 0.022)
        pt = np.arange(plen) / SR
        exc = rng.standard_normal(plen) * np.exp(-pt / 0.0018)
        tap = resonator(exc, rng.uniform(3800, 8800), rng.uniform(7, 14)) * rng.uniform(0.35, 0.95)
        out[p0 : p0 + plen] += tap
    return highpass(out, 1800.0)


def gen_drizzle_squeeze(seed: int) -> np.ndarray:
    """Thick glossy chocolate sauce squeezing smoothly from pastry bottle."""
    rng = np.random.default_rng(seed)
    n = int(SR * 0.38)
    t = np.arange(n) / SR
    pn = pink_noise(n, rng)
    creamy = bandpass(pn, 320, 1350, order=2) * np.sin(np.pi * t / 0.38) ** 0.7 * 0.65
    squish = np.sin(2 * np.pi * (340 + 180 * t) * t) * np.exp(-((t - 0.16) ** 2) / 0.012) * 0.25
    return highpass(creamy + squish, 140.0)


def gen_table_clatter(seed: int) -> np.ndarray:
    """Tiny crisp candy flake or glossy cherry tapping smooth white studio desk."""
    rng = np.random.default_rng(seed)
    n = int(SR * 0.09)
    t = np.arange(n) / SR
    exc = rng.standard_normal(n) * np.exp(-t / 0.0014)
    exc[0] += 2.2
    f1 = rng.uniform(2400, 4200)
    f2 = f1 * rng.uniform(1.6, 2.2)
    clack = (
        0.7 * resonator(exc, f1, 11.0)
        + 0.55 * resonator(exc, f2, 9.5)
        + 0.3 * bandpass(exc, 5500, 11000)
    ) * np.exp(-t / 0.018)
    return highpass(clack, 400.0)


def main():
    stems = {}
    for i in range(1, 7):
        stems[f"crack_micro_0{i}"] = gen_micro_crack(100 + i * 17, size_scale=0.82 + i * 0.08)
    for i in range(1, 5):
        stems[f"crack_crunch_0{i}"] = gen_crunch_burst(200 + i * 29)
    for i in range(1, 4):
        stems[f"squish_wet_0{i}"] = gen_wet_squish(300 + i * 19)
    stems["glaze_dip_01"] = gen_glaze_dip(401)
    stems["hairdryer_loop"] = gen_hairdryer_loop(501)
    stems["rub_powder_loop"] = gen_rub_powder_loop(601)
    stems["charm_plop_01"] = gen_charm_plop(701)
    stems["sprinkle_shake_01"] = gen_sprinkle_rattle(801)
    stems["drizzle_sauce_01"] = gen_drizzle_squeeze(901)
    for i in range(1, 4):
        stems[f"table_clatter_0{i}"] = gen_table_clatter(1000 + i * 23)

    for name, wav in stems.items():
        path = save_mp3(wav, name)
        print(f"[gen_asmr_audio] {name}.mp3 ({os.path.getsize(path)} bytes)")
    print("[gen_asmr_audio] Generated all 22 ASMR Foley stems cleanly.")


if __name__ == "__main__":
    main()
