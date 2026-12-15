"""
Generate seamless high-detail procedural PBR micro-textures for nienie-rosa:
  1. public/textures/voronoi_crack.png (RGBA):
     R = spatially clustered Voronoi cell shatter threshold (0.05..0.95)
     G = smooth distance to cell boundary (F2 - F1) for hairline cracks & 3D rim thickness
     B = fine secondary fracture web
     A = per-cell micro-tilt variation
  2. public/textures/sugar_crust_normal.png (RGB tangent-space normal)
  3. public/textures/sugar_crust_roughness.png (L porous matte sugar/wax shell)
  4. public/textures/sugar_crust_speckle.png (RGB fine dried frosting/sugar flecks)
  5. public/textures/silicone_wrinkle_normal.png (RGB stress micro-wrinkle normal)
  6. public/textures/strawberry_albedo.png & strawberry_normal.png (recessed seed dimples!)

Run:
  python3 tools/gen_textures.py
"""

import os
import numpy as np
from PIL import Image

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "textures"))
os.makedirs(OUT_DIR, exist_ok=True)


def tileable_fbm(size: int, octaves=(4, 8, 16, 32), weights=(0.45, 0.3, 0.16, 0.09), seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    y = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    xx, yy = np.meshgrid(x, y)

    for freq, w in zip(octaves, weights):
        grid = rng.random((freq, freq), dtype=np.float32)
        fx = xx * freq
        fy = yy * freq
        ix = np.floor(fx).astype(np.int32)
        iy = np.floor(fy).astype(np.int32)
        tx = fx - ix
        ty = fy - iy
        # Smoothstep interpolation
        sx = tx * tx * (3.0 - 2.0 * tx)
        sy = ty * ty * (3.0 - 2.0 * ty)

        ix0 = ix % freq
        ix1 = (ix + 1) % freq
        iy0 = iy % freq
        iy1 = (iy + 1) % freq

        c00 = grid[iy0, ix0]
        c10 = grid[iy0, ix1]
        c01 = grid[iy1, ix0]
        c11 = grid[iy1, ix1]

        top = c00 * (1.0 - sx) + c10 * sx
        bot = c01 * (1.0 - sx) + c11 * sx
        acc += (top * (1.0 - sy) + bot * sy) * w

    mn, mx = acc.min(), acc.max()
    return (acc - mn) / max(mx - mn, 1e-6)


def height_to_normal(height: np.ndarray, strength: float = 2.0) -> np.ndarray:
    """Compute tileable tangent-space normal map from [0..1] heightfield."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def tileable_voronoi(size: int, grid_n: int, jitter: float = 0.82, seed: int = 7):
    """Exact seamless periodic Voronoi F1, F2-F1 edge distance, and cell ID."""
    rng = np.random.default_rng(seed)
    pts_x = (np.arange(grid_n)[None, :] + 0.5 + (rng.random((grid_n, grid_n)) - 0.5) * jitter)
    pts_y = (np.arange(grid_n)[:, None] + 0.5 + (rng.random((grid_n, grid_n)) - 0.5) * jitter)
    cell_rand = rng.random((grid_n, grid_n)).astype(np.float32)
    cell_tilt = rng.random((grid_n, grid_n)).astype(np.float32)

    coords = np.linspace(0, grid_n, size, endpoint=False, dtype=np.float32)
    xx, yy = np.meshgrid(coords, coords)
    gx = np.floor(xx).astype(np.int32)
    gy = np.floor(yy).astype(np.int32)

    d1 = np.full((size, size), 1e9, dtype=np.float32)
    d2 = np.full((size, size), 1e9, dtype=np.float32)
    best_r = np.zeros((size, size), dtype=np.float32)
    best_t = np.zeros((size, size), dtype=np.float32)

    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            nx = (gx + ox) % grid_n
            ny = (gy + oy) % grid_n
            px = pts_x[ny, nx] + ((gx + ox) - nx)
            py = pts_y[ny, nx] + ((gy + oy) - ny)
            dist = np.sqrt((xx - px) ** 2 + (yy - py) ** 2)

            mask1 = dist < d1
            d2 = np.where(mask1, d1, np.minimum(d2, dist))
            d1 = np.where(mask1, dist, d1)
            best_r = np.where(mask1, cell_rand[ny, nx], best_r)
            best_t = np.where(mask1, cell_tilt[ny, nx], best_t)

    edge_dist = np.clip((d2 - d1) * 1.9, 0.0, 1.0)
    return d1, edge_dist, best_r, best_t


def make_voronoi_crack():
    size = 512
    # Macro flakes (14x14) + fine secondary sub-cracks (30x30)
    _, edge_big, cell_r, cell_t = tileable_voronoi(size, grid_n=14, jitter=0.88, seed=101)
    _, edge_small, cell_r2, _ = tileable_voronoi(size, grid_n=28, jitter=0.85, seed=202)
    low_noise = tileable_fbm(size, octaves=(3, 6, 12), weights=(0.55, 0.3, 0.15), seed=303)

    # Organic flake peel threshold: combines cell ID + low-freq blob so flakes peel in natural clusters
    peel_thresh = np.clip(0.58 * cell_r + 0.22 * cell_r2 + 0.20 * low_noise, 0.04, 0.96)
    # Organic wavy hairline distance
    edge_combined = np.clip(edge_big * 0.85 + edge_small * 0.15, 0.0, 1.0)
    # Fine sub-crack mask (bright near hairline cracks)
    sub_crack = np.clip(1.0 - edge_small * 3.2, 0.0, 1.0)

    rgba = np.stack([peel_thresh, edge_combined, sub_crack, cell_t], axis=-1)
    img = Image.fromarray(np.clip(rgba * 255.0, 0, 255).astype(np.uint8), mode="RGBA")
    path = os.path.join(OUT_DIR, "voronoi_crack.png")
    img.save(path)
    print(f"[gen_textures] Saved {path}")


def make_sugar_crust_maps():
    size = 512
    rng = np.random.default_rng(512)
    base = tileable_fbm(size, octaves=(8, 16, 32, 64), weights=(0.25, 0.28, 0.27, 0.20), seed=55)
    # Fine crystalline sugar/wax grains
    grains = rng.random((size, size), dtype=np.float32)
    # Slight Gaussian-like 3x3 smoothing for realistic rounded sugar grains
    grains_s = (
        grains * 0.4
        + (np.roll(grains, 1, 0) + np.roll(grains, -1, 0) + np.roll(grains, 1, 1) + np.roll(grains, -1, 1)) * 0.12
        + (np.roll(np.roll(grains, 1, 0), 1, 1) + np.roll(np.roll(grains, -1, 0), -1, 1)) * 0.06
    )

    # Tiny pores / dried air micro-pinholes (seen on real dipped wax/frosting crusts)
    pores = (rng.random((size, size)) > 0.992).astype(np.float32)
    pores = np.maximum(
        pores,
        0.5 * (np.roll(pores, 1, 0) + np.roll(pores, -1, 0) + np.roll(pores, 1, 1) + np.roll(pores, -1, 1)),
    )
    pores = np.clip(pores, 0.0, 1.0)

    height = np.clip(base * 0.52 + grains_s * 0.48 - pores * 0.38, 0.0, 1.0)
    normal = height_to_normal(height, strength=3.4)
    Image.fromarray(normal, mode="RGB").save(os.path.join(OUT_DIR, "sugar_crust_normal.png"))

    rough = np.clip(0.58 + base * 0.24 + (grains_s - 0.5) * 0.20 + pores * 0.14, 0.35, 0.96)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").save(os.path.join(OUT_DIR, "sugar_crust_roughness.png"))

    # Subtle dried crust speckle (tiny white sugar dust + faint pastel crystalline dots, like ref frame_13)
    speckle = np.ones((size, size, 3), dtype=np.float32)
    white_dust = np.clip((grains - 0.84) * 5.0, 0.0, 1.0) * 0.16
    dark_speck = (rng.random((size, size)) > 0.9935).astype(np.float32)
    # Soften dark specks into tiny organic vanilla/sugar flecks
    dark_speck = np.clip(
        dark_speck * 0.65
        + 0.35 * (np.roll(dark_speck, 1, 0) + np.roll(dark_speck, 1, 1)),
        0.0,
        1.0,
    )
    speckle[:, :, 0] = np.clip(0.98 + white_dust - dark_speck * 0.42, 0.45, 1.0)
    speckle[:, :, 1] = np.clip(0.96 + white_dust - dark_speck * 0.44, 0.42, 1.0)
    speckle[:, :, 2] = np.clip(0.99 + white_dust - dark_speck * 0.36, 0.48, 1.0)
    Image.fromarray((speckle * 255).astype(np.uint8), mode="RGB").save(os.path.join(OUT_DIR, "sugar_crust_speckle.png"))
    print("[gen_textures] Saved sugar_crust_{normal,roughness,speckle}.png")


def make_silicone_wrinkle_normal():
    size = 512
    # Anisotropic rippled micro-wrinkles that emerge under finger compression
    y = np.linspace(0, 2 * np.pi, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, 2 * np.pi, size, endpoint=False, dtype=np.float32)
    xx, yy = np.meshgrid(x, y)
    warp = tileable_fbm(size, octaves=(4, 8, 16), weights=(0.5, 0.32, 0.18), seed=88)
    ripples = 0.5 + 0.5 * np.sin(xx * 18.0 + warp * 5.5) * np.cos(yy * 7.0 - warp * 3.0)
    fine = tileable_fbm(size, octaves=(16, 32, 64), weights=(0.45, 0.35, 0.2), seed=99)
    height = np.clip(ripples * 0.62 + fine * 0.38, 0.0, 1.0)
    normal = height_to_normal(height, strength=3.0)
    Image.fromarray(normal, mode="RGB").save(os.path.join(OUT_DIR, "silicone_wrinkle_normal.png"))
    print("[gen_textures] Saved silicone_wrinkle_normal.png")


def make_strawberry_maps():
    """Photorealistic crimson strawberry skin with recessed seed dimples + golden achenes."""
    size = 512
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    # Rich crimson base with subtle organic mottling & lighter pale-pink shoulder near top (v -> 1)
    mottle = tileable_fbm(size, octaves=(4, 8, 16), weights=(0.5, 0.3, 0.2), seed=77)
    r = np.clip(0.76 + 0.14 * mottle - 0.10 * (1.0 - vv), 0.42, 0.92)
    g = np.clip(0.08 + 0.06 * mottle + 0.14 * np.power(vv, 3.0), 0.04, 0.35)
    b = np.clip(0.11 + 0.05 * mottle + 0.10 * np.power(vv, 3.0), 0.05, 0.30)

    # Heightfield: plump glossy flesh with recessed dimples + tiny raised golden seeds
    height = 0.68 + 0.06 * mottle

    # Hex-staggered seed lattice
    rows = 12
    cols = 14
    rng = np.random.default_rng(777)
    for row in range(1, rows - 1):
        vc = (row + 0.5) / rows
        row_cols = max(6, int(cols * (0.45 + 0.65 * math.sin(vc * math.pi))))
        for col in range(row_cols):
            uc = ((col + (0.5 if row % 2 else 0.0)) / row_cols + (rng.random() - 0.5) * 0.015) % 1.0
            v_pos = vc + (rng.random() - 0.5) * 0.015
            # Periodic distance in u, direct in v
            du = np.abs(uu - uc)
            du = np.minimum(du, 1.0 - du) * 1.15
            dv = (vv - v_pos) * 0.92
            d2 = du * du + dv * dv

            # Recessed dimple bowl
            dimple = np.exp(-d2 / (0.024 * 0.024))
            height -= 0.42 * dimple
            # Darken dimple shadow subtly
            r = np.where(dimple > 0.15, r * (1.0 - 0.32 * dimple), r)
            g = np.where(dimple > 0.15, g * (1.0 - 0.35 * dimple), g)
            b = np.where(dimple > 0.15, b * (1.0 - 0.35 * dimple), b)

            # Tiny raised golden-cream teardrop seed (achene) inside dimple
            seed_d2 = (du * 1.45) ** 2 + ((dv + 0.004) * 0.95) ** 2
            seed_mask = np.clip(1.0 - np.sqrt(seed_d2) / 0.0115, 0.0, 1.0)
            seed_bump = seed_mask * seed_mask
            height += 0.36 * seed_bump
            mix = np.clip(seed_mask * 1.6, 0.0, 1.0)
            r = r * (1.0 - mix) + 0.93 * mix
            g = g * (1.0 - mix) + 0.78 * mix
            b = b * (1.0 - mix) + 0.44 * mix

    albedo = np.stack([r, g, b], axis=-1)
    Image.fromarray(np.clip(albedo * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "strawberry_albedo.png")
    )
    normal = height_to_normal(np.clip(height, 0.0, 1.0), strength=4.5)
    Image.fromarray(normal, mode="RGB").save(os.path.join(OUT_DIR, "strawberry_normal.png"))
    print("[gen_textures] Saved strawberry_{albedo,normal}.png")


import math

if __name__ == "__main__":
    make_voronoi_crack()
    make_sugar_crust_maps()
    make_silicone_wrinkle_normal()
    make_strawberry_maps()
    print("[gen_textures] All PBR textures generated successfully.")
