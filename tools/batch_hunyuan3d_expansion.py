#!/usr/bin/env python3
"""
Batch 2D -> 3D Hunyuan3D-2 + Blender 5.2.1 watertight GLB generator for the 16-asset
viral squishy expansion pack (nienie-rosa v2.1+).

Outputs:
  - Raw 20k-tri Hunyuan3D-2 GLBs -> assets_3d/hunyuan_raw/<name>.glb (cached & resumable)
  - Watertight mobile GLBs       -> assets_3d/expansion_glbs/<name>.glb (~70-100 KB each)
"""

import json
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONCEPTS_DIR = ROOT / "assets_3d" / "concepts"
RAW_GLB_DIR = ROOT / "assets_3d" / "hunyuan_raw"
OUT_EXPANSION_DIR = ROOT / "assets_3d" / "expansion_glbs"
CLI_PATH = Path("/Users/rosa/rosa_games/game-skills/skills/10-dev/03-art-audio/colab-gpu-studio/scripts/hunyuan3d_cli.py")
BLENDER_BIN = "/Applications/Blender.app/Contents/MacOS/Blender"
BLENDER_OPT = ROOT / "tools" / "blender_process_asset.py"

# Priority order:
# 1) 4 upgrades replacing remaining procedural toppings & hanging rack tools
# 2) 6 viral Douyin/Xiaohongshu squishy inner charms
# 3) 6 viral bakery / cream-glue surface toppings
EXPANSION_SPECS = [
    # --- Tier A: Complete existing workshop slots (zero procedural leftovers!) ---
    {"name": "topping_blueberry",   "tris": 1800, "size": 0.16, "tex": 384},
    {"name": "topping_mint",        "tris": 1800, "size": 0.24, "tex": 384},
    {"name": "tool_tweezers",       "tris": 1800, "size": 0.44, "tex": 384},
    {"name": "tool_sprinkle_shaker","tris": 1800, "size": 0.40, "tex": 384},
    # --- Tier B: 6 mega-viral real-world squishy inner charms ---
    {"name": "charm_cat_paw",       "tris": 2000, "size": 0.25, "tex": 448},
    {"name": "charm_capybara",      "tris": 2200, "size": 0.26, "tex": 448},
    {"name": "charm_seal",          "tris": 2000, "size": 0.24, "tex": 448},
    {"name": "charm_boba_cup",      "tris": 2000, "size": 0.25, "tex": 448},
    {"name": "charm_egg_yolk",      "tris": 1800, "size": 0.22, "tex": 384},
    {"name": "charm_mango_cube",    "tris": 1800, "size": 0.23, "tex": 384},
    # --- Tier C: 6 mega-viral patisserie & cream-glue toppings ---
    {"name": "topping_macaron",     "tris": 2000, "size": 0.26, "tex": 448},
    {"name": "topping_oreo",        "tris": 2000, "size": 0.25, "tex": 448},
    {"name": "topping_peach",       "tris": 1800, "size": 0.25, "tex": 384},
    {"name": "topping_bow",         "tris": 2000, "size": 0.26, "tex": 448},
    {"name": "topping_waffle",      "tris": 1800, "size": 0.26, "tex": 384},
    {"name": "topping_donut",       "tris": 2000, "size": 0.27, "tex": 448},
    # --- Tier D: Final hanging rack tool + 3 iconic Chinese/Japanese food charms ---
    {"name": "tool_powder_sieve",   "tris": 1800, "size": 0.44, "tex": 384},
    {"name": "charm_xiaolongbao",   "tris": 2000, "size": 0.24, "tex": 448},
    {"name": "charm_cheese_mochi",  "tris": 2000, "size": 0.25, "tex": 448},
    {"name": "charm_dango",         "tris": 1800, "size": 0.27, "tex": 384},
]


def check_endpoint_health():
    ep_file = Path.home() / ".config" / "hunyuan3d" / "endpoint.json"
    if not ep_file.exists():
        print("❌ 未找到 ~/.config/hunyuan3d/endpoint.json")
        sys.exit(1)
    cfg = json.loads(ep_file.read_text(encoding="utf-8"))
    url = cfg["endpoint"].rstrip("/") + "/v1/health"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {cfg['token']}"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    print(f"✅ Colab 健康检查通过: {data}", flush=True)
    if not data.get("texture_ready", False):
        print("❌ texture_ready=false，中止生成", flush=True)
        sys.exit(1)


def main():
    RAW_GLB_DIR.mkdir(parents=True, exist_ok=True)
    OUT_EXPANSION_DIR.mkdir(parents=True, exist_ok=True)
    check_endpoint_health()

    done_count = 0
    failed = []
    for idx, spec in enumerate(EXPANSION_SPECS, 1):
        name = spec["name"]
        concept = CONCEPTS_DIR / f"{name}.png"
        raw_glb = RAW_GLB_DIR / f"{name}.glb"
        final_glb = OUT_EXPANSION_DIR / f"{name}.glb"

        if not concept.exists():
            print(f"[{idx}/{len(EXPANSION_SPECS)}] ⚠️ 缺少概念图 {concept}，跳过", flush=True)
            continue

        try:
            if not raw_glb.exists():
                print(f"\n[{idx}/{len(EXPANSION_SPECS)}] 🚀 Colab Hunyuan3D-2 生成 3D: {name} ...", flush=True)
                subprocess.run(
                    [
                        sys.executable,
                        str(CLI_PATH),
                        "--image", str(concept),
                        "--output", str(raw_glb),
                        "--octree", "288",
                        "--max-faces", "20000",
                    ],
                    check=True,
                )
            else:
                print(f"[{idx}/{len(EXPANSION_SPECS)}] 复用已有原始 GLB: {raw_glb.name}", flush=True)

            print(f"[{idx}/{len(EXPANSION_SPECS)}] 🔧 Blender 5.2 水密减面 -> {final_glb.name}", flush=True)
            subprocess.run(
                [
                    BLENDER_BIN, "--background", "--python", str(BLENDER_OPT), "--",
                    "--input", str(raw_glb),
                    "--output", str(final_glb),
                    "--target-tris", str(spec["tris"]),
                    "--size", str(spec["size"]),
                    "--tex-size", str(spec["tex"]),
                ],
                check=True,
            )
            done_count += 1
        except Exception as exc:
            print(f"[{idx}/{len(EXPANSION_SPECS)}] ❌ {name} 失败: {exc}", flush=True)
            failed.append(name)

    total_kb = sum(p.stat().st_size for p in OUT_EXPANSION_DIR.glob("*.glb")) / 1024.0
    print(f"\n🎉 扩展 3D 资产完成 {done_count}/{len(EXPANSION_SPECS)} 件 -> {OUT_EXPANSION_DIR}（总计 {total_kb:.1f} KB）", flush=True)
    if failed:
        print(f"⚠️ 失败清单: {failed}", flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
