"""
Bake a tailor-made 360-degree Equirectangular Studio Lightbox HDRI (.hdr)
using local Blender 5.2.1 LTS Cycles for photorealistic silicone, jelly,
and bakery glaze reflections in Three.js PMREMGenerator.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/bake_studio_hdri.py
"""

import math
import os
import bpy

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "env"))
os.makedirs(OUT_DIR, exist_ok=True)
OUT_PATH = os.path.join(OUT_DIR, "studio_softbox.hdr")

# Clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.cycles.diffuse_bounces = 1
scene.cycles.glossy_bounces = 1

scene.render.resolution_x = 512
scene.render.resolution_y = 256
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "HDR"
scene.render.filepath = OUT_PATH

# World soft studio ambience (cool-neutral lightbox dome)
world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
wnodes = world.node_tree.nodes
wlinks = world.node_tree.links
wnodes.clear()

tex_coord = wnodes.new("ShaderNodeTexCoord")
sep_xyz = wnodes.new("ShaderNodeSeparateXYZ")
map_range = wnodes.new("ShaderNodeMapRange")
map_range.inputs["From Min"].default_value = -0.35
map_range.inputs["From Max"].default_value = 0.85
map_range.inputs["To Min"].default_value = 0.0
map_range.inputs["To Max"].default_value = 1.0
map_range.clamp = True

color_ramp = wnodes.new("ShaderNodeValToRGB")
color_ramp.color_ramp.elements[0].position = 0.0
color_ramp.color_ramp.elements[0].color = (0.76, 0.79, 0.86, 1.0)  # Soft lower bounce
color_ramp.color_ramp.elements[1].position = 1.0
color_ramp.color_ramp.elements[1].color = (0.94, 0.96, 1.0, 1.0)  # Bright cool studio ceiling

bg = wnodes.new("ShaderNodeBackground")
bg.inputs["Strength"].default_value = 0.92
out_w = wnodes.new("ShaderNodeOutputWorld")

wlinks.new(tex_coord.outputs["Generated"], sep_xyz.inputs["Vector"])
wlinks.new(sep_xyz.outputs["Z"], map_range.inputs["Value"])
wlinks.new(map_range.outputs["Result"], color_ramp.inputs["Fac"])
wlinks.new(color_ramp.outputs["Color"], bg.inputs["Color"])
wlinks.new(bg.outputs["Background"], out_w.inputs["Surface"])


def add_softbox(name, location, rotation_deg, scale, color, strength):
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    obj.scale = scale

    mat = bpy.data.materials.new(f"Mat_{name}")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    # Soft feathered softbox edge using UV distance from center
    tc = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Location"].default_value = (-0.5, -0.5, 0.0)
    mapping.inputs["Scale"].default_value = (2.0, 2.0, 1.0)

    grad = nodes.new("ShaderNodeTexGradient")
    grad.gradient_type = "QUADRATIC_SPHERE"

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.35
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    mult = nodes.new("ShaderNodeMath")
    mult.operation = "MULTIPLY"
    mult.inputs[1].default_value = strength

    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)

    out = nodes.new("ShaderNodeOutputMaterial")
    links.new(tc.outputs["UV"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], grad.inputs["Vector"])
    links.new(grad.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], mult.inputs[0])
    links.new(mult.outputs["Value"], em.inputs["Strength"])
    links.new(em.outputs["Emission"], out.inputs["Surface"])

    obj.data.materials.append(mat)
    return obj


# 1. Large overhead softbox strip (sweeping glossy jelly top reflection)
add_softbox("TopSoftbox", (0.0, 0.4, 4.2), (180, 0, 12), (5.4, 2.4, 1.0), (1.0, 0.99, 0.98), 4.2)

# 2. Key left-front warm softbox (crisp food photography highlight)
add_softbox("KeyLeftSoftbox", (-4.4, -2.0, 2.5), (62, 0, -64), (3.6, 2.4, 1.0), (1.0, 0.96, 0.92), 6.5)

# 3. Rim right-back cool softbox (icy crystal blue-lilac edge highlight)
add_softbox("RimRightSoftbox", (4.5, 2.2, 2.0), (68, 0, 118), (3.8, 2.2, 1.0), (0.86, 0.93, 1.0), 5.2)

# 4. Crisp miniature catchlight bar (gives cherries, berries & glaze jewel glints)
add_softbox("CatchlightBar", (-1.8, -4.2, 3.6), (48, 0, -22), (2.2, 0.55, 1.0), (1.0, 1.0, 1.0), 9.0)

# 5. Subtle warm pastel bounce card on right-front
add_softbox("FillPinkBounce", (3.8, -2.8, 0.6), (82, 0, 52), (3.4, 1.8, 1.0), (1.0, 0.93, 0.97), 2.1)

# 6. Soft dark-studio negative fill strips on far low horizon for glassy refraction contrast!
add_softbox("NegFillLeft", (-5.5, 1.6, 0.1), (90, 0, -106), (2.6, 1.2, 1.0), (0.18, 0.22, 0.34), 0.35)
add_softbox("NegFillRight", (5.5, -1.2, 0.1), (90, 0, 78), (2.4, 1.1, 1.0), (0.20, 0.24, 0.36), 0.35)

# 360-degree equirectangular panoramic camera at origin
cam_data = bpy.data.cameras.new("EnvCam")
cam_data.type = "PANO"
cam_data.panorama_type = "EQUIRECTANGULAR"
cam_obj = bpy.data.objects.new("EnvCam", cam_data)
scene.collection.objects.link(cam_obj)
cam_obj.location = (0.0, 0.0, 0.0)
cam_obj.rotation_euler = (math.radians(90.0), 0.0, 0.0)
scene.camera = cam_obj

bpy.ops.render.render(write_still=True)
print(f"[bake_studio_hdri] Saved HDRI -> {OUT_PATH} ({os.path.getsize(OUT_PATH)} bytes)")
