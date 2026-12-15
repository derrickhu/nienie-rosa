"""
Reusable Blender 5.2.1 LTS headless batch processor for AI-generated 3D charms/toppings
(e.g., Hunyuan3D-2 GLBs from colab-gpu-studio) -> clean game-ready GLB for nienie-rosa.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender_process_asset.py -- \
      --input raw_charm.glb --output public/models/charm_penguin.glb --target-tris 900 --size 0.24
"""

import argparse
import sys
import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--target-tris", type=int, default=900)
    p.add_argument("--size", type=float, default=0.22, help="Normalized max dimension in meters")
    p.add_argument("--tex-size", type=int, default=384, help="Max embedded texture resolution (px)")
    p.add_argument("--jpeg-quality", type=int, default=84, help="JPEG quality for embedded GLB textures")
    return p.parse_args(argv)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.input)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh found in {args.input}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()

    obj = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # CRITICAL: Weld split glTF UV-seam vertices into a 100% watertight manifold BEFORE decimation!
    # Without this, Hunyuan3D xatlas UV patches rip open visible cracks during Decimate.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-4, use_sharp_edge_from_normals=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Center pivot & normalize max dimension
    bbox = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    mn = Vector((min(v.x for v in bbox), min(v.y for v in bbox), min(v.z for v in bbox)))
    mx = Vector((max(v.x for v in bbox), max(v.y for v in bbox), max(v.z for v in bbox)))
    center = (mn + mx) * 0.5
    max_dim = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z, 1e-5)

    obj.location -= center
    bpy.ops.object.transform_apply(location=True)
    scale = args.size / max_dim
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(scale=True)

    # Decimate cleanly while preserving UV boundaries (delimit={'UV'}) & watertight silhouette
    target_tris = max(1800, args.target_tris)
    tri_count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tri_count > target_tris:
        mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.delimit = {"UV"}
        mod.ratio = max(0.05, target_tris / float(tri_count))
        bpy.ops.object.modifier_apply(modifier=mod.name)

    bpy.ops.object.shade_smooth()

    # Resize packed textures cleanly to mobile-friendly resolution so all 10 GLBs fit inside WeChat 4MB!
    for img in bpy.data.images:
        w, h = img.size[0], img.size[1]
        if w > args.tex_size or h > args.tex_size:
            scale_t = args.tex_size / float(max(w, h))
            nw = max(64, int(round(w * scale_t)))
            nh = max(64, int(round(h * scale_t)))
            img.scale(nw, nh)
            img.pack()

    # Keep PBR material bright & soft-glossy for our Japanese bakery studio lighting
    for mat in bpy.data.materials:
        if mat.use_nodes and mat.node_tree:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    if "Metallic" in node.inputs and not node.inputs["Metallic"].is_linked:
                        node.inputs["Metallic"].default_value = 0.0
                    if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                        node.inputs["Roughness"].default_value = min(0.55, max(0.22, node.inputs["Roughness"].default_value))

    # IMPORTANT: Disable Draco so Three.js GLTFLoader parses natively on WeChat MiniGame (no WASM/Worker needed!)
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=args.jpeg_quality,
        export_draco_mesh_compression_enable=False,
    )
    print(f"[blender_process_asset] Exported {args.output} ({len(obj.data.polygons)} polys)")


if __name__ == "__main__":
    main()
