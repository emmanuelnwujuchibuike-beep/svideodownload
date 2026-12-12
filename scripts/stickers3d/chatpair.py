"""
"Chat and meet others downloading on Frenz" — a boy and a girl, 3D cartoon style, each holding a phone and chatting,
with chat bubbles floating between them (owner 2026-12-12). Cycles on the CPU, transparent ground.

  blender.exe -b --factory-startup -P chatpair.py -- <out.png> [width] [height] [samples]
"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "C:/Users/u/frenzsave-motion/chatpair/chatpair.png"
W = int(argv[1]) if len(argv) > 1 else 960
H = int(argv[2]) if len(argv) > 2 else 640
SAMPLES = int(argv[3]) if len(argv) > 3 else 48

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x = W
sc.render.resolution_y = H
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "AgX"
try:
    sc.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass


def hexc(h):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), 1)


def mat(name, col, rough=0.45, coat=0.3, emit=0.0, sss=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = hexc(col)
    p.inputs["Roughness"].default_value = rough
    if "Coat Weight" in p.inputs:
        p.inputs["Coat Weight"].default_value = coat
    if sss and "Subsurface Weight" in p.inputs:
        p.inputs["Subsurface Weight"].default_value = sss
        p.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.3)
        p.inputs["Subsurface Scale"].default_value = 0.05
    if emit:
        key = "Emission Color" if "Emission Color" in p.inputs else "Emission"
        p.inputs[key].default_value = hexc(col)
        p.inputs["Emission Strength"].default_value = emit
    return m


TEX = "C:/Users/u/frenzsave-motion/chatpair/tex/"


def fabric(name, col, normal, diffuse=None, scale=6.0, rough=0.8, strength=0.9):
    """Real cloth: a CC0 Poly Haven fabric normal map (and denim colour), tinted to the garment's colour."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = rough
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (scale, scale, scale)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nimg = nt.nodes.new("ShaderNodeTexImage")
    nimg.image = bpy.data.images.load(TEX + normal)
    nimg.image.colorspace_settings.name = "Non-Color"
    nimg.projection = "BOX"
    nimg.projection_blend = 0.3
    nt.links.new(mp.outputs["Vector"], nimg.inputs["Vector"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = strength
    nt.links.new(nimg.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    if diffuse:
        dimg = nt.nodes.new("ShaderNodeTexImage")
        dimg.image = bpy.data.images.load(TEX + diffuse)
        dimg.projection = "BOX"
        dimg.projection_blend = 0.3
        nt.links.new(mp.outputs["Vector"], dimg.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.85
        nt.links.new(dimg.outputs["Color"], mix.inputs[6])
        mix.inputs[7].default_value = hexc(col)
        nt.links.new(mix.outputs[2], p.inputs["Base Color"])
    else:
        p.inputs["Base Color"].default_value = hexc(col)
    return m


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def sphere(loc, r, scale=(1, 1, 1), m=None, parent=None, seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=loc)
    o = smooth(bpy.context.active_object)
    o.scale = scale
    if m:
        o.data.materials.append(m)
    if parent:
        o.parent = parent
    return o


def capsule(a, b, r, m, parent=None):
    """A limb from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r, depth=d.length, location=(a + b) / 2)
    c = smooth(bpy.context.active_object)
    c.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    c.data.materials.append(m)
    for p in (a, b):
        sphere(p, r, m=m, parent=parent)
    if parent:
        c.parent = parent
    return c


def rounded_box(loc, size, bevel, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    bv = o.modifiers.new("b", "BEVEL")
    bv.width = bevel
    bv.segments = 6
    bv.limit_method = "NONE"
    smooth(o)
    o.data.materials.append(m)
    return o


SKIN = mat("skin", "#F2C29B", rough=0.5, coat=0.1, sss=0.25)
SKIN2 = mat("skin2", "#C98A62", rough=0.5, coat=0.1, sss=0.25)
WHITE = mat("eyew", "#FFFFFF", rough=0.2, coat=0.6)
IRIS = mat("iris", "#3B2A20", rough=0.15, coat=1.0)
SHINE = mat("shine", "#FFFFFF", emit=2.0)
BLUSH = mat("blush", "#FF8FA3", rough=0.6)
MOUTH = mat("mouth", "#8C2F39", rough=0.4)
PHONE = mat("phone", "#1B1B22", rough=0.25, coat=1.0)


def phone(loc, rot, parent):
    body = rounded_box(loc, (0.17, 0.03, 0.3), 0.03, PHONE, rot)
    body.parent = parent
    # the lit screen faces the character (a chat open on it)
    scr = rounded_box(Vector(loc) + Vector((0, 0.017, 0)), (0.15, 0.004, 0.27), 0.02, mat("screen", "#7FB2FF", emit=1.6), rot)
    scr.parent = parent
    return body


def character(x, facing, hair_col, shirt_col, girl, skin):
    """A chibi character standing at x, turned by `facing` radians, holding a phone up at chest height."""
    root = bpy.data.objects.new(f"char{x}", None)
    sc.collection.objects.link(root)
    root.location = (x, 0, 0)
    root.rotation_euler = (0, 0, facing)
    # real cloth (CC0 Poly Haven textures): a woven-cotton hoodie / knit sweater, denim jeans / denim skirt
    shirt = fabric(f"shirt{x}", shirt_col, "fabric_pattern_07_nor_gl_1k.jpg", scale=7.0, rough=0.85)
    pants = fabric(f"pants{x}", "#6F8FC9" if girl else "#4D6FB3", "denim_fabric_nor_gl_1k.jpg", "denim_fabric_diff_1k.jpg", scale=4.0)
    shoes = mat(f"shoes{x}", "#FFFFFF", rough=0.35, coat=0.5)
    sole = mat(f"sole{x}", "#E9E6EF", rough=0.6)
    lace = mat(f"lace{x}", "#D9D6E2", rough=0.7)
    hair = mat(f"hair{x}", hair_col, rough=0.35, coat=0.6)
    # legs and shoes
    for s in (-1, 1):
        capsule((0.13 * s, 0, 0.12), (0.13 * s, 0, 0.55), 0.085, pants, root)
        sphere((0.13 * s, -0.05, 0.08), 0.1, (1, 1.5, 0.72), shoes, root)
        sole_o = rounded_box((0.13 * s, -0.05, 0.02), (0.2, 0.32, 0.04), 0.015, sole)
        sole_o.parent = root
        for k in range(3):
            capsule((0.09 * s + 0.0, -0.14 + k * 0.03, 0.14), (0.17 * s, -0.14 + k * 0.03, 0.14), 0.006, lace, root)
    # body: a soft pear (shirt), a girl's skirt flares a little
    sphere((0, 0, 0.82), 0.33, (1, 0.8, 1.05), shirt, root)
    if not girl:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.2, minor_radius=0.075, location=(0, 0.1, 1.13), rotation=(math.radians(70), 0, 0))
        hood = smooth(bpy.context.active_object)
        hood.data.materials.append(shirt)
        hood.parent = root
        cord = mat(f"cord{x}", "#F4F1FA", rough=0.6)
        for s2 in (-1, 1):
            capsule((0.06 * s2, -0.25, 1.1), (0.07 * s2, -0.3, 0.92), 0.01, cord, root)
            sphere((0.07 * s2, -0.3, 0.9), 0.018, m=cord, parent=root)
        pocket = rounded_box((0, -0.27, 0.72), (0.3, 0.04, 0.14), 0.04, shirt)
        pocket.parent = root
    else:
        # the knit sweater's rolled collar
        bpy.ops.mesh.primitive_torus_add(major_radius=0.15, minor_radius=0.05, location=(0, 0, 1.12))
        col_o = smooth(bpy.context.active_object)
        col_o.data.materials.append(shirt)
        col_o.parent = root
    if girl:
        bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=0.38, radius2=0.26, depth=0.28, location=(0, 0, 0.58))
        sk = smooth(bpy.context.active_object)
        sk.data.materials.append(pants)
        sk.parent = root
    # arms bent up holding the phone in front of the chest
    for s in (-1, 1):
        capsule((0.3 * s, 0, 1.0), (0.2 * s, -0.22, 0.86), 0.07, shirt, root)
        capsule((0.2 * s, -0.22, 0.86), (0.08 * s, -0.36, 1.0), 0.06, skin, root)
    phone((0, -0.4, 1.06), (math.radians(-20), 0, 0), root)
    # the head: big and round (chibi), cheeks, eyes looking at the phone, a smile
    head = sphere((0, 0, 1.55), 0.42, (1, 0.95, 0.98), skin, root)
    for s in (-1, 1):
        sphere((0.42 * s, 0, 1.55), 0.08, (0.6, 1, 1), skin, root)  # ears
        sphere((0.15 * s, -0.36, 1.53), 0.085, (1, 0.6, 1.1), WHITE, root)
        sphere((0.15 * s, -0.42, 1.5), 0.055, (1, 0.6, 1.1), IRIS, root)
        sphere((0.17 * s, -0.455, 1.53), 0.018, m=SHINE, parent=root)
        sphere((0.27 * s, -0.33, 1.42), 0.06, (1, 0.4, 0.6), BLUSH, root)
        # brows
        capsule((0.09 * s, -0.38, 1.66), (0.21 * s, -0.36, 1.68), 0.012, hair, root)
    cu = bpy.data.curves.new(f"smile{x}", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.014
    cu.bevel_resolution = 4
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(2)
    for k, (px, pz) in enumerate(((-0.08, 1.41), (0.0, 1.36), (0.08, 1.41))):
        bp = sp.bezier_points[k]
        bp.co = (px, -0.405, pz)
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    mo = bpy.data.objects.new(f"smile{x}", cu)
    sc.collection.objects.link(mo)
    mo.data.materials.append(MOUTH)
    mo.parent = root
    # hair
    if girl:
        sphere((0, 0.05, 1.68), 0.45, (1.02, 0.98, 0.72), hair, root)  # cap
        sphere((0, -0.25, 1.78), 0.3, (1.1, 0.5, 0.35), hair, root)  # fringe
        for s in (-1, 1):
            sphere((0.4 * s, 0.05, 1.5), 0.17, (0.7, 0.8, 1.6), hair, root)  # side locks
            sphere((0.36 * s, 0.1, 1.95), 0.16, m=hair, parent=root)  # buns
        bow = mat(f"bow{x}", "#FF5C8A", rough=0.4, coat=0.6)
        sphere((0.3, -0.05, 1.98), 0.07, (1.4, 0.7, 1), bow, root)
    else:
        sphere((0, 0.04, 1.7), 0.45, (1.02, 1, 0.7), hair, root)
        for i, (hx, hz) in enumerate(((-0.22, 1.88), (-0.05, 1.95), (0.12, 1.93), (0.27, 1.84))):
            bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.12, radius2=0.0, depth=0.26, location=(hx, -0.12, hz), rotation=(math.radians(-50), math.radians(10 * (i - 1.5)), 0))
            c = smooth(bpy.context.active_object)
            c.data.materials.append(hair)
            c.parent = root
    return root


character(-0.85, math.radians(22), "#3A2A22", "#0A84FF", girl=False, skin=SKIN2)
character(0.85, math.radians(-22), "#5A2E1E", "#FF7AA8", girl=True, skin=SKIN)

# chat bubbles floating between them (brand blue and lilac), with typing dots
BUBBLE_B = mat("bubbleb", "#0A84FF", rough=0.25, coat=0.9)
BUBBLE_P = mat("bubblep", "#6C4DFF", rough=0.25, coat=0.9)
DOT = mat("dot", "#FFFFFF", rough=0.3, emit=0.4)
for (bx, bz, m, s) in ((-0.3, 2.35, BUBBLE_B, 0.24), (0.32, 2.15, BUBBLE_P, 0.21)):
    b = sphere((bx, -0.1, bz), s, (1.35, 0.55, 1), m)
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.07, radius2=0.0, depth=0.16, location=(bx + (0.12 if bx < 0 else -0.12), -0.1, bz - s * 0.85), rotation=(0, math.radians(160 if bx < 0 else 200), 0))
    t = smooth(bpy.context.active_object)
    t.data.materials.append(m)
    for i in (-1, 0, 1):
        sphere((bx + i * 0.09, -0.24, bz), 0.035, m=DOT)
# a small heart rising (they're friends now)
HEART = mat("heart", "#FF5C8A", rough=0.3, coat=0.9, emit=0.2)
sphere((0.0, -0.1, 2.62), 0.07, m=HEART)
sphere((-0.05, -0.1, 2.66), 0.06, m=HEART)
sphere((0.05, -0.1, 2.66), 0.06, m=HEART)

# soft studio
world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.9, 0.9, 0.98, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
sc.world = world


def light(name, loc, energy, size):
    l = bpy.data.lights.new(name, "AREA")
    l.size = size
    l.energy = energy
    o = bpy.data.objects.new(name, l)
    sc.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector((0, 0, 1.2)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


light("key", (-2.5, -4, 4), 900, 4)
light("fill", (3, -3, 2), 350, 4)
light("rim", (0, 3, 3), 500, 3)
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
floor = bpy.context.active_object
floor.is_shadow_catcher = True

bpy.ops.object.camera_add(location=(0, -7.0, 1.45))
cam = bpy.context.active_object
cam.data.lens = 52
cam.rotation_euler = (math.radians(88), 0, 0)
sc.camera = cam
sc.render.filepath = OUT
print("[chatpair] rendering", flush=True)
bpy.ops.render.render(write_still=True)
print("[chatpair] wrote", OUT, flush=True)
