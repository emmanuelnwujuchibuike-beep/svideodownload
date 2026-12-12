"""
Frenz 3D gift stickers: twelve toy-like models, each rendered as a 360-degree turntable on a transparent ground.

  blender.exe -b --factory-startup -P stickers.py -- <out_dir> <slug|all> [frames] [size] [still]

Writes <out_dir>/<slug>/0001.png ... (RGBA). Every model is built from primitives here (no downloaded assets).
"""
import bpy
import math
import os
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else os.path.join(os.path.dirname(__file__), "frames")
WHICH = argv[1] if len(argv) > 1 else "all"
FRAMES = int(argv[2]) if len(argv) > 2 else 48
SIZE = int(argv[3]) if len(argv) > 3 else 384
STILL = len(argv) > 4 and argv[4] == "still"


def hexc(h, a=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)


# ───────────────────────────── scene ─────────────────────────────

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = SIZE
    sc.render.resolution_y = SIZE
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    try:
        sc.eevee.taa_render_samples = 24
    except Exception:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.82, 0.84, 0.9, 1)
    bg.inputs[1].default_value = 0.55
    sc.world = world
    return sc


def mat(name, a, b=None, metal=0.0, rough=0.35, coat=0.6, emit=0.0, axis="Z", transmission=0.0):
    """Principled material; with b, a vertical (object-space) gradient from b (bottom) to a (top)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    for key in ("Coat Weight", "Clearcoat"):
        if key in p.inputs:
            p.inputs[key].default_value = coat
            break
    if transmission and "Transmission Weight" in p.inputs:
        p.inputs["Transmission Weight"].default_value = transmission
    col_out = None
    if b is None:
        p.inputs["Base Color"].default_value = hexc(a)
    else:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        nt.links.new(sep.outputs[axis], ramp.inputs[0])
        ramp.color_ramp.elements[0].color = hexc(b)
        ramp.color_ramp.elements[1].color = hexc(a)
        nt.links.new(ramp.outputs[0], p.inputs["Base Color"])
        col_out = ramp.outputs[0]
    if emit:
        key = "Emission Color" if "Emission Color" in p.inputs else "Emission"
        if col_out is not None:
            nt.links.new(col_out, p.inputs[key])
        else:
            p.inputs[key].default_value = hexc(a)
        p.inputs["Emission Strength"].default_value = emit
    return m


ROOT = None


def put(obj, material=None, smooth=True, parent=True):
    if material is not None:
        obj.data.materials.clear()
        obj.data.materials.append(material)
    if smooth and obj.type == "MESH":
        for poly in obj.data.polygons:
            poly.use_smooth = True
    if parent:
        obj.parent = ROOT
    return obj


def uv_sphere(loc=(0, 0, 0), r=1.0, scale=(1, 1, 1), seg=48, ring=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc)
    o = bpy.context.active_object
    o.scale = scale
    return o


def cyl(loc=(0, 0, 0), r=1.0, depth=1.0, verts=64, rot=(0, 0, 0), fill="NGON"):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot, end_fill_type=fill)
    return bpy.context.active_object


def cone(loc=(0, 0, 0), r1=1.0, r2=0.0, depth=1.0, verts=64, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    return bpy.context.active_object


def torus(loc=(0, 0, 0), R=1.0, r=0.25, rot=(0, 0, 0), maj=64, mnr=24):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=maj, minor_segments=mnr)
    return bpy.context.active_object


def bevel(o, w=0.06, seg=4):
    m = o.modifiers.new("bevel", "BEVEL")
    m.width = w
    m.segments = seg
    m.limit_method = "ANGLE"
    return o


def puffy_curve(points, extrude=0.22, depth=0.22, name="shape", sharp=()):
    """A closed 2D outline in the XZ plane (facing the camera), extruded and rounded like a balloon."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = extrude
    cu.bevel_depth = depth
    cu.bevel_resolution = 6
    cu.resolution_u = 24
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for i, (x, y) in enumerate(points):
        bp = sp.bezier_points[i]
        bp.co = (x, y, 0)
        t = "VECTOR" if i in sharp else "AUTO"
        bp.handle_left_type = t
        bp.handle_right_type = t
    sp.use_cyclic_u = True
    sp.use_smooth = True
    o = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(o)
    o.rotation_euler = (math.pi / 2, 0, 0)
    return o


# ───────────────────────────── models ─────────────────────────────

def m_heart():
    pts = [(0, -1.0), (0.62, -0.42), (0.98, 0.12), (0.9, 0.62), (0.5, 0.86), (0, 0.55), (-0.5, 0.86), (-0.9, 0.62), (-0.98, 0.12), (-0.62, -0.42)]
    o = puffy_curve(pts, 0.12, 0.3, "heart", sharp=(0, 5))
    put(o, mat("heart", "#FF7EA6", "#E0245E", rough=0.25, coat=1.0))
    # a glossy highlight bead
    put(uv_sphere((-0.48, -0.36, 0.5), 0.1, (1.4, 0.6, 1)), mat("hl", "#FFFFFF", rough=0.1, emit=0.6))


def m_rose():
    red = mat("petal", "#FF4D6D", "#B5122E", rough=0.4, coat=0.5)
    # petals: squashed spheres in a spiral, tighter toward the centre
    for i in range(14):
        a = i * 2.4
        rad = 0.12 + 0.045 * i
        z = 0.55 - 0.012 * i
        p = uv_sphere((rad * math.cos(a) * 0.9, rad * math.sin(a) * 0.9, z), 0.36 - 0.006 * i, (1.0, 0.55, 0.9))
        p.rotation_euler = (0.25 + 0.035 * i, 0, a + math.pi / 2)
        put(p, red)
    put(uv_sphere((0, 0, 0.62), 0.2, (1, 1, 1.1)), mat("core", "#C9173A", rough=0.4))
    green = mat("stem", "#3BCB6B", "#16833C", rough=0.45, coat=0.3)
    put(cyl((0, 0, -0.45), 0.07, 1.4), green)
    for s in (-1, 1):
        lf = uv_sphere((0.3 * s, 0, -0.45), 0.3, (1.0, 0.18, 0.45))
        lf.rotation_euler = (0, -0.6 * s, 0)
        put(lf, green)


def m_flame():
    outer = uv_sphere((0, 0, 0), 0.8, (1, 1, 1.25))
    # pull the top into a point and twist it a little
    for v in outer.data.vertices:
        z = v.co.z
        if z > 0:
            k = (z / 0.8) ** 1.6
            v.co.x *= 1 - 0.85 * k
            v.co.y *= 1 - 0.85 * k
            v.co.z += 0.9 * k
            ang = 0.5 * k
            x, y = v.co.x, v.co.y
            v.co.x, v.co.y = x * math.cos(ang) - y * math.sin(ang), x * math.sin(ang) + y * math.cos(ang)
            v.co.x += 0.12 * k
    put(outer, mat("flame", "#FF2E12", "#FFB800", rough=0.3, coat=0.4, emit=0.35))
    for s in (-1, 1):
        t = uv_sphere((0.5 * s, 0, -0.25), 0.38, (1, 1, 1.2))
        for v in t.data.vertices:
            if v.co.z > 0:
                k = (v.co.z / 0.38) ** 1.5
                v.co.x *= 1 - 0.85 * k
                v.co.y *= 1 - 0.85 * k
                v.co.z += 0.85 * k
                v.co.x += 0.22 * k * s
        put(t, mat(f"tongue{s}", "#FF3A14", "#FF9A1F", rough=0.3, emit=0.35))


def m_star():
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = 1.0 if i % 2 == 0 else 0.46
        pts.append((r * math.cos(a), r * math.sin(a)))
    o = puffy_curve(pts, 0.1, 0.16, "star", sharp=tuple(range(10)))
    put(o, mat("gold", "#FFE07A", "#F5A300", metal=0.75, rough=0.22, coat=0.8))


def m_cake():
    sponge = mat("sponge", "#FFE3B8", "#F4B97A", rough=0.55, coat=0.2)
    icing = mat("icing", "#FFB3D1", "#FF6FA8", rough=0.25, coat=0.9)
    plate = mat("plate", "#FFFFFF", "#DADCE8", rough=0.2, coat=1.0)
    put(bevel(cyl((0, 0, -0.78), 1.1, 0.1)), plate)
    put(bevel(cyl((0, 0, -0.45), 0.9, 0.55), 0.08), sponge)
    put(bevel(cyl((0, 0, -0.13), 0.94, 0.14), 0.06), icing)
    put(bevel(cyl((0, 0, 0.17), 0.62, 0.45), 0.08), sponge)
    put(bevel(cyl((0, 0, 0.42), 0.66, 0.12), 0.05), icing)
    # icing drops and sprinkles
    for i in range(12):
        a = i * math.tau / 12
        put(uv_sphere((0.92 * math.cos(a), 0.92 * math.sin(a), -0.24), 0.09, (1, 1, 1.5)), icing)
    cols = ["#0A84FF", "#6C4DFF", "#FFD24A", "#3BCB6B"]
    for i in range(10):
        a = i * 2.39
        put(cyl((0.4 * math.cos(a), 0.4 * math.sin(a), 0.49), 0.025, 0.09, 12, (1.2, 0, a)), mat(f"spr{i}", cols[i % 4], rough=0.3))
    put(bevel(cyl((0, 0, 0.72), 0.06, 0.5, 24), 0.02), mat("candle", "#6C4DFF", "#0A84FF", rough=0.3))
    fl = uv_sphere((0, 0, 1.06), 0.09, (1, 1, 1.7))
    put(fl, mat("cflame", "#FFF2A0", "#FF9A1F", emit=2.0))


def m_coffee():
    cup = mat("cup", "#6C4DFF", "#0A84FF", rough=0.2, coat=1.0)
    c = cyl((0, 0, 0), 0.72, 1.05)
    c.scale = (1, 1, 1)
    bpy.context.view_layer.objects.active = c
    # taper the bottom
    for v in c.data.vertices:
        if v.co.z < 0:
            v.co.x *= 0.78
            v.co.y *= 0.78
    sol = c.modifiers.new("shell", "SOLIDIFY")
    sol.thickness = 0.08
    # remove the top cap so it's a real cup
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for poly in c.data.polygons:
        if poly.normal.z > 0.9:
            poly.select = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT")
    bevel(c, 0.03, 3)
    put(c, cup)
    put(cyl((0, 0, 0.47), 0.665, 0.02), mat("coffee", "#8A4B2A", "#5B2D17", rough=0.2, coat=0.8))
    # latte heart
    pts = [(0, -1.0), (0.62, -0.42), (0.98, 0.12), (0.9, 0.62), (0.5, 0.86), (0, 0.55), (-0.5, 0.86), (-0.9, 0.62), (-0.98, 0.12), (-0.62, -0.42)]
    h = puffy_curve(pts, 0.0, 0.02, "latte", sharp=(0, 5))
    h.rotation_euler = (0, 0, 0)
    h.scale = (0.3, 0.3, 0.3)
    h.location = (0, 0, 0.49)
    put(h, mat("foam", "#FFF1DC", rough=0.5))
    put(torus((0.78, 0, 0.02), 0.27, 0.075, (math.pi / 2, 0, 0)), cup)
    put(bevel(cyl((0, 0, -0.58), 1.05, 0.08), 0.04), mat("saucer", "#FFFFFF", "#DADCE8", rough=0.2, coat=1.0))
    steam = mat("steam", "#FFFFFF", rough=0.5, emit=0.4)
    for i, x in enumerate((-0.22, 0.2)):
        for j in range(3):
            put(uv_sphere((x + 0.09 * math.sin(j * 2.2 + i), 0, 0.78 + 0.22 * j), 0.11 - 0.025 * j), steam)


def m_moon():
    # crescent: a puffy disc with a round bite taken out of its right side
    moon = uv_sphere((0, 0, 0), 1.0, (1, 0.42, 1), 64, 32)
    cut = uv_sphere((0.55, 0, 0.22), 0.82, (1, 3, 1), 64, 32)
    b = moon.modifiers.new("cut", "BOOLEAN")
    b.operation = "DIFFERENCE"
    b.solver = "EXACT"
    b.object = cut
    bpy.context.view_layer.objects.active = moon
    bpy.ops.object.modifier_apply(modifier="cut")
    bpy.data.objects.remove(cut, do_unlink=True)
    bevel(moon, 0.04, 4)
    put(moon, mat("moon", "#FFE680", "#FFB31A", rough=0.35, coat=0.7, emit=0.15))
    # little stars around it
    for (x, z, s) in ((0.72, 0.55, 0.2), (0.9, -0.1, 0.13), (0.6, -0.6, 0.1)):
        pts = []
        for i in range(10):
            a = math.pi / 2 + i * math.pi / 5
            r = 1.0 if i % 2 == 0 else 0.45
            pts.append((r * math.cos(a), r * math.sin(a)))
        st = puffy_curve(pts, 0.1, 0.12, "mini", sharp=tuple(range(10)))
        st.scale = (s, s, s)
        st.location = (x, 0, z)
        put(st, mat(f"ms{x}", "#FFFFFF", "#CFE3FF", rough=0.2, emit=0.6))


def m_planet():
    p = uv_sphere((0, 0, 0), 0.72)
    put(p, mat("planet", "#9B7BFF", "#4A2FD6", rough=0.35, coat=0.6))
    for i, z in enumerate((-0.35, 0.05, 0.38)):
        band = torus((0, 0, z), math.sqrt(max(0.01, 0.72 ** 2 - z ** 2)) + 0.005, 0.035)
        put(band, mat(f"band{i}", "#C9B8FF", rough=0.4))
    ring = torus((0, 0, 0), 1.12, 0.09, (0, 0, 0), 96, 16)
    ring.scale = (1, 1, 0.18)
    ring.rotation_euler = (0.42, -0.25, 0)
    put(ring, mat("ring", "#7FD0FF", "#0A84FF", rough=0.25, coat=0.9, axis="X"))
    put(uv_sphere((-1.05, -0.2, 0.75), 0.12), mat("moonlet", "#FFD24A", rough=0.3, emit=0.3))


def m_rocket():
    body = mat("body", "#FFFFFF", "#DDE1EE", rough=0.2, coat=1.0)
    accent = mat("accent", "#6C4DFF", "#0A84FF", rough=0.25, coat=1.0)
    hull = uv_sphere((0, 0, 0), 0.42, (1, 1, 2.1))
    for v in hull.data.vertices:
        if v.co.z > 0:
            k = v.co.z / 0.42
            v.co.x *= 1 - 0.25 * k * k
            v.co.y *= 1 - 0.25 * k * k
    put(hull, body)
    nose = uv_sphere((0, 0, 0.62), 0.27, (1, 1, 1.3))
    for v in nose.data.vertices:
        if v.co.z < -0.05:
            v.co.z = -0.05
    put(nose, accent)
    put(torus((0, -0.36, 0.18), 0.17, 0.045, (math.pi / 2, 0, 0)), accent)
    put(uv_sphere((0, -0.36, 0.18), 0.15, (1, 0.5, 1)), mat("glass", "#7FD0FF", "#0A84FF", rough=0.05, coat=1.0, emit=0.2))
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 2
        fin = bpy.ops.mesh.primitive_cube_add(size=1, location=(0.42 * math.cos(a), 0.42 * math.sin(a), -0.55))
        f = bpy.context.active_object
        f.scale = (0.32, 0.06, 0.42)
        f.rotation_euler = (0, 0, a)
        for v in f.data.vertices:
            if v.co.z > 0 and v.co.x > 0:
                v.co.z -= 0.6
        put(bevel(f, 0.03, 3), accent)
    put(cone((0, 0, -0.98), 0.24, 0.16, 0.18), mat("nozzle", "#8C90A8", rough=0.3, metal=0.6))
    fl = uv_sphere((0, 0, -1.28), 0.2, (1, 1, 1.7))
    for v in fl.data.vertices:
        if v.co.z < 0:
            k = -v.co.z / 0.2
            v.co.x *= 1 - 0.7 * k
            v.co.y *= 1 - 0.7 * k
    put(fl, mat("fire", "#FFE45A", "#FF4B1F", emit=1.6, axis="Z"))
    ROOT.rotation_euler = (0, 0.35, 0)


def m_diamond():
    # brilliant cut: a low cone pavilion + a short crown + table, flat-shaded facets
    gem = mat("gem", "#B8F0FF", "#1E7BFF", rough=0.05, coat=1.0, metal=0.15, emit=0.12)
    crown = cone((0, 0, 0.18), 1.0, 0.62, 0.36, 16)
    put(crown, gem, smooth=False)
    pav = cone((0, 0, -0.55), 1.0, 0.0, 1.1, 16, (math.pi, 0, 0))
    put(pav, gem, smooth=False)
    for i in range(4):
        a = i * math.tau / 4 + 0.5
        sp = uv_sphere((1.05 * math.cos(a), -0.6, 0.6 + 0.2 * math.sin(a)), 0.05)
        put(sp, mat(f"spk{i}", "#FFFFFF", emit=3.0))
    ROOT.rotation_euler = (0.25, 0, 0)


def m_gift():
    box = mat("box", "#8A6BFF", "#5A3BE0", rough=0.3, coat=0.9)
    ribbon = mat("ribbon", "#FFD24A", "#FF9F1A", rough=0.25, coat=0.9, metal=0.3)
    b = bpy.ops.mesh.primitive_cube_add(size=1.4, location=(0, 0, -0.25))
    put(bevel(bpy.context.active_object, 0.08, 5), box)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.53))
    lid = bpy.context.active_object
    lid.scale = (1.56, 1.56, 0.28)
    put(bevel(lid, 0.05, 4), box)
    for rot in (0, math.pi / 2):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.0))
        r = bpy.context.active_object
        r.scale = (0.26, 1.6, 1.62)
        r.rotation_euler = (0, 0, rot)
        put(bevel(r, 0.03, 3), ribbon)
    for s in (-1, 1):
        loop = torus((0.32 * s, 0, 0.86), 0.3, 0.1, (math.pi / 2, 0.55 * s, 0))
        loop.scale = (1, 0.8, 1)
        put(loop, ribbon)
    put(uv_sphere((0, 0, 0.75), 0.15), ribbon)


def m_crown():
    gold = mat("gold", "#FFE58A", "#F0A000", metal=0.85, rough=0.2, coat=0.7)
    band = cyl((0, 0, -0.35), 0.95, 0.5, 96, fill="NOTHING")
    sol = band.modifiers.new("shell", "SOLIDIFY")
    sol.thickness = 0.12
    put(bevel(band, 0.02, 3), gold)
    put(torus((0, 0, -0.1), 0.95, 0.05, (0, 0, 0), 96), gold)
    for i in range(5):
        a = i * math.tau / 5 + math.pi / 2
        x, y = 0.9 * math.cos(a), 0.9 * math.sin(a)
        put(cone((x, y, 0.22), 0.26, 0.04, 0.65, 24), gold)
        put(uv_sphere((x * 1.0, y * 1.0, 0.6), 0.1), gold)
    gems = ["#E0245E", "#0A84FF", "#3BCB6B", "#6C4DFF", "#E0245E"]
    for i in range(5):
        a = i * math.tau / 5 + math.pi / 2 + math.pi / 5
        put(uv_sphere((0.99 * math.cos(a), 0.99 * math.sin(a), -0.35), 0.11, (1, 1, 1.2)), mat(f"gem{i}", gems[i], rough=0.05, coat=1.0, emit=0.25))
    put(torus((0, 0, -0.62), 0.97, 0.05, (0, 0, 0), 96), gold)
    ROOT.rotation_euler = (0.32, 0, 0)


MODELS = {
    "heart": m_heart, "rose": m_rose, "flame": m_flame, "star": m_star, "cake": m_cake, "coffee": m_coffee,
    "moon": m_moon, "planet": m_planet, "rocket": m_rocket, "diamond": m_diamond, "gift": m_gift, "crown": m_crown,
}


# ───────────────────────────── render ─────────────────────────────

def frame_and_light(sc):
    bpy.context.view_layer.update()
    pts = []
    for o in ROOT.children_recursive:
        if o.type in ("MESH", "CURVE"):
            for c in o.bound_box:
                pts.append(o.matrix_world @ Vector(c))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (mn + mx) / 2
    # turning around Z: the widest the object gets is its XY radius from the centre axis
    rxy = max(math.hypot(p.x - centre.x, p.y - centre.y) for p in pts)
    hz = (mx.z - mn.z) / 2
    # move the model so it turns around its own centre
    pivot = bpy.data.objects.new("pivot", None)
    sc.collection.objects.link(pivot)
    pivot.location = centre
    ROOT.parent = pivot
    ROOT.location -= centre
    bpy.ops.object.camera_add(location=(0, -10, 1.6))
    cam = bpy.context.active_object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.0 * max(rxy, hz * 1.03) * 1.08
    cam.rotation_euler = (math.radians(90 - 9), 0, 0)
    cam.location = centre + Vector((0, -10 * math.cos(math.radians(9)), 10 * math.sin(math.radians(9))))
    sc.camera = cam

    def area(name, loc, energy, size, color=(1, 1, 1)):
        l = bpy.data.lights.new(name, "AREA")
        l.energy = energy
        l.size = size
        l.color = color
        o = bpy.data.objects.new(name, l)
        sc.collection.objects.link(o)
        o.location = centre + Vector(loc)
        d = centre - o.location
        o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

    area("key", (-3.5, -4.5, 4.5), 700, 4.0, (1.0, 0.97, 0.93))
    area("fill", (4.5, -3.5, 1.0), 260, 5.0, (0.9, 0.93, 1.0))
    area("rim", (1.5, 4.5, 3.5), 520, 3.0, (0.85, 0.85, 1.0))
    return pivot


def render(slug):
    global ROOT
    sc = reset()
    ROOT = bpy.data.objects.new("root", None)
    sc.collection.objects.link(ROOT)
    MODELS[slug]()
    pivot = frame_and_light(sc)
    out = os.path.join(OUT, slug)
    os.makedirs(out, exist_ok=True)
    sc.frame_start = 1
    sc.frame_end = 1 if STILL else FRAMES
    # the turntable: one full turn, frame FRAMES+1 == frame 1, so the loop is seamless
    pivot.rotation_euler = (0, 0, 0)
    pivot.keyframe_insert("rotation_euler", index=2, frame=1)
    pivot.rotation_euler = (0, 0, math.tau)
    pivot.keyframe_insert("rotation_euler", index=2, frame=FRAMES + 1)
    try:
        for fc in pivot.animation_data.action.fcurves:
            for k in fc.keyframe_points:
                k.interpolation = "LINEAR"
    except Exception:
        # Blender 5 layered actions
        for layer in pivot.animation_data.action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for fc in bag.fcurves:
                        for k in fc.keyframe_points:
                            k.interpolation = "LINEAR"
    sc.render.filepath = os.path.join(out, "")
    bpy.ops.render.render(animation=True)


slugs = list(MODELS) if WHICH == "all" else WHICH.split(",")
for s in slugs:
    render(s)
    print("[stickers3d] done", s)
