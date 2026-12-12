"""
Blender finishing pass on the owner's chat illustration (2026-12-12): crisper line art, a soft bloom on the brights
(neon heart, screens), one brand-lilac grade, a light vignette and fine film grain — so it reads as a finished render,
not a raw AI image. Compositor only (Blender 5.3).
  blender -b --factory-startup -P refine.py -- <src.png> <out.png>
"""
import bpy, sys, random
argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
img = bpy.data.images.load(SRC)
W, H = img.size
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGB"
sc.view_settings.view_transform = "Standard"
sc.render.use_compositing = True
sc.render.use_sequencer = False
tree = bpy.data.node_groups.new("refine", "CompositorNodeTree")
tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
sc.compositing_node_group = tree
N, L = tree.nodes, tree.links
def S(n, name, v, i=0):
    hits = [s for s in n.inputs if s.name == name]
    hits[i].default_value = v
src = N.new("CompositorNodeImage"); src.image = img
sharp = N.new("CompositorNodeFilter"); S(sharp, "Type", "Diamond Sharpen"); S(sharp, "Factor", 0.3)
L.new(src.outputs["Image"], sharp.inputs["Image"])
glare = N.new("CompositorNodeGlare"); S(glare, "Type", "Bloom"); S(glare, "Quality", "High"); S(glare, "Threshold", 0.82); S(glare, "Strength", 0.4); S(glare, "Size", 0.45)
L.new(sharp.outputs["Image"], glare.inputs["Image"])
cb = N.new("CompositorNodeColorBalance"); S(cb, "Lift", (1.0, 0.985, 1.03, 1.0), 1); S(cb, "Gain", (1.0, 0.99, 1.02, 1.0), 1)
L.new(glare.outputs["Image"], cb.inputs["Image"])
hs = N.new("CompositorNodeHueSat"); S(hs, "Saturation", 0.93); S(hs, "Value", 1.0)
L.new(cb.outputs["Image"], hs.inputs["Image"])
# vignette: a soft ellipse, multiplied in gently
mask = N.new("CompositorNodeEllipseMask"); S(mask, "Size", (1.15, 1.05)); S(mask, "Value", 1.0)
blur = N.new("CompositorNodeBlur"); S(blur, "Size", (260.0, 260.0))
L.new(mask.outputs["Mask"], blur.inputs["Image"])
vig = N.new("ShaderNodeMix"); vig.data_type = "RGBA"; vig.blend_type = "MULTIPLY"
vig.inputs[0].default_value = 0.0
fac_v = N.new("ShaderNodeMix"); fac_v.data_type = "FLOAT"
# fac = 0.18 * (1 - mask)
inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
L.new(blur.outputs["Image"], inv.inputs[1])
mul = N.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.22
L.new(inv.outputs[0], mul.inputs[0])
L.new(mul.outputs[0], vig.inputs[0])
L.new(hs.outputs["Image"], vig.inputs[6])
vig.inputs[7].default_value = (0.42, 0.36, 0.62, 1.0)  # a lilac-tinted darkening, not grey
# film grain: a noise image made here, overlaid faintly
g = bpy.data.images.new("grain", W, H, alpha=False)
rnd = random.Random(7)
px = []
for _ in range(W * H):
    v = 0.5 + (rnd.random() - 0.5) * 0.5
    px += (v, v, v, 1.0)
g.pixels.foreach_set(px)
gn = N.new("CompositorNodeImage"); gn.image = g
grain = N.new("ShaderNodeMix"); grain.data_type = "RGBA"; grain.blend_type = "OVERLAY"; grain.inputs[0].default_value = 0.07
L.new(vig.outputs[2], grain.inputs[6]); L.new(gn.outputs["Image"], grain.inputs[7])
out = N.new("NodeGroupOutput")
L.new(grain.outputs[2], out.inputs[0])
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("[refine] wrote", OUT, flush=True)
