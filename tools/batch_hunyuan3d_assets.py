#!/usr/bin/env python3
"""
One-click batch 2D -> 3D Hunyuan3D-2 + Blender 5.2.1 GLB optimizer for nienie-rosa!

Prerequisites (run once after starting Colab L4 GPU with colab_hunyuan3d.ipynb):
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/hunyuan3d_cli.py \
      --save-endpoint "https://xxxx.trycloudflare.com" --token "<TOKEN>"

Then run:
  python3 tools/batch_hunyuan3d_assets.py
"""

import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONCEPTS_DIR = ROOT / "assets_3d" / "concepts"
RAW_GLB_DIR = ROOT / "assets_3d" / "hunyuan_raw"
OUT_MODELS_DIR = ROOT / "public" / "models"
CLI_PATH = Path("/Users/rosa/rosa_games/game-skills/skills/10-dev/03-art-audio/colab-gpu-studio/scripts/hunyuan3d_cli.py")
BLENDER_BIN = "/Applications/Blender.app/Contents/MacOS/Blender"
BLENDER_OPT = ROOT / "tools" / "blender_process_asset.py"

# Target world dimensions (meters) & poly budgets tuned for mobile WeChat 60fps
ASSET_SPECS = [
    {"name": "charm_penguin", "tris": 1000, "size": 0.24, "tex": 384},
    {"name": "charm_snowman", "tris": 950, "size": 0.25, "tex": 384},
    {"name": "charm_bear", "tris": 950, "size": 0.23, "tex": 384},
    {"name": "topping_strawberry", "tris": 900, "size": 0.30, "tex": 384},
    {"name": "topping_cherry", "tris": 750, "size": 0.28, "tex": 384},
    {"name": "topping_raspberry", "tris": 950, "size": 0.22, "tex": 384},
    {"name": "topping_cream", "tris": 850, "size": 0.22, "tex": 384},
    {"name": "tool_hairdryer", "tris": 1200, "size": 0.72, "tex": 512},
    {"name": "tool_sauce_bottle", "tris": 850, "size": 0.42, "tex": 384},
    {"name": "tool_piping_bag", "tris": 900, "size": 0.46, "tex": 384},
]


def check_endpoint_health():
    ep_file = Path.home() / ".config" / "hunyuan3d" / "endpoint.json"
    if not ep_file.exists():
        print("❌ 未找到 ~/.config/hunyuan3d/endpoint.json，请先绑定 Colab 隧道：")
        print(f"   python3 {CLI_PATH} --save-endpoint <URL> --token <TOKEN>")
        sys.exit(1)
    cfg = json.loads(ep_file.read_text(encoding="utf-8"))
    url = cfg["endpoint"].rstrip("/") + "/v1/health"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {cfg['token']}"})
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"❌ Colab Hunyuan3D 服务不可达 ({url}): {e}")
        sys.exit(1)
    print(f"✅ Colab 健康检查通过: {data}")
    if not data.get("texture_ready", False):
        print("⚠️ 警告：texture_ready=false，产出将是纯白模！请确认 Colab L4 贴图插件已编译就绪。")
        sys.exit(1)


def main():
    RAW_GLB_DIR.mkdir(parents=True, exist_ok=True)
    OUT_MODELS_DIR.mkdir(parents=True, exist_ok=True)
    check_endpoint_health()

    for idx, spec in enumerate(ASSET_SPECS, 1):
        name = spec["name"]
        concept = CONCEPTS_DIR / f"{name}.png"
        raw_glb = RAW_GLB_DIR / f"{name}.glb"
        final_glb = OUT_MODELS_DIR / f"{name}.glb"

        if not concept.exists():
            print(f"[{idx}/{len(ASSET_SPECS)}] ⚠️ 缺少概念图 {concept}，跳过")
            continue

        if not raw_glb.exists():
            print(f"\n[{idx}/{len(ASSET_SPECS)}] 🚀 Colab Hunyuan3D-2 生成 3D: {name} ...")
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
            print(f"[{idx}/{len(ASSET_SPECS)}] 复用已有原始 GLB: {raw_glb.name}")

        print(f"[{idx}/{len(ASSET_SPECS)}] 🔧 Blender 5.2 减面归一化 -> {final_glb.name}")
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

    total_kb = sum(p.stat().st_size for p in OUT_MODELS_DIR.glob("*.glb")) / 1024.0
    print(f"\n🎉 全部 3D 模型已优化入库 {OUT_MODELS_DIR}（总计 {total_kb:.1f} KB）")


if __name__ == "__main__":
    main()
