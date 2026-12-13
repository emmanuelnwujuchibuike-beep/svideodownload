# Hero pictures for download.frenzsave.com (owner, 2026-12-12: the emmanuelstudio page-hero style, rendered in Blender,
# each matching what its page is for). A white plaster wall, one scene to the right of the type:
#   day   = the light theme: morning sun through a paned window and a plant out of frame, so the wall is never flat
#   night = the dark theme: the Frenz blue wash from the left, violet from the right, a warm spot on the scene
# Two cameras: `wide` (2:1, the scene at three quarters across, the wall clear on the left for the type) and `tall`
# (10:16 for phones, the scene in the top third, the wall below clear for the type and the paste box).
#
#   blender -b --factory-startup -P scripts/art/download-heroes.py -- <out.png> <scene> <day|night> <wide|tall> [scale] [samples]
#   then: node scripts/art/download-heroes-encode.mjs <folder>
#
# Scenes (lib/download-site/hero-art.ts maps every page to one):
#   home guides tiktok instagram snapchat facebook posts pinterest telegram video clipping devices formats everyday help
import bpy, bmesh, math, random, sys
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
OUT, SHOT, MOOD, CAM = a[:4]
SCALE = float(a[4]) if len(a) > 4 else 1
SAMPLES = int(a[5]) if len(a) > 5 else 64
NIGHT = MOOD == "night"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = random.Random(11)
rad = math.radians

# Frenz brand colours in linear RGB (#3D5AFE blue, #7B3FE4 violet)
BLUE = (.047, .102, .991)
VIOLET = (.198, .050, .776)


# ---- Materials ------------------------------------------------------------------
def mat(name, rough=.5, metal=0, colour=(.5, .5, .5), coat=0, glow=0, glow_colour=None, trans=0, ior=1.45):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = .05
    b.inputs["Transmission Weight"].default_value = trans
    b.inputs["IOR"].default_value = ior
    if glow:
        b.inputs["Emission Color"].default_value = (*(glow_colour or colour), 1)
        b.inputs["Emission Strength"].default_value = glow
    return m, m.node_tree, b


def node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        n.inputs[k.replace("_", " ")].default_value = v
    return n


def ramp(nt, src, stops):
    r = nt.nodes.new("ShaderNodeValToRGB")
    for i, (p, c) in enumerate(stops):
        e = r.color_ramp.elements[i] if i < 2 else r.color_ramp.elements.new(p)
        e.position, e.color = p, (*c, 1)
    nt.links.new(src, r.inputs[0])
    return r.outputs[0]


def bump(nt, b, src, strength, distance):
    n = node(nt, "ShaderNodeBump", Strength=strength, Distance=distance)
    nt.links.new(src, n.inputs["Height"])
    nt.links.new(n.outputs[0], b.inputs["Normal"])


def coords(nt, scale=(1, 1, 1)):
    c = nt.nodes.new("ShaderNodeTexCoord")
    m = nt.nodes.new("ShaderNodeMapping")
    m.inputs["Scale"].default_value = scale
    nt.links.new(c.outputs["Object"], m.inputs["Vector"])
    return m.outputs[0]


def plaster():
    """Hand-trowelled white lime plaster: soft clouding, long trowel sweeps, a fine sand grain."""
    m, nt, b = mat("plaster", .86)
    v = coords(nt)
    cloud = node(nt, "ShaderNodeTexNoise", Scale=.9, Detail=8, Roughness=.6)
    sweep_v = coords(nt, (3.2, 1, .7))
    sweep = node(nt, "ShaderNodeTexNoise", Scale=2.4, Detail=6, Roughness=.55, Distortion=.6)
    grain = node(nt, "ShaderNodeTexNoise", Scale=180, Detail=4, Roughness=.7)
    nt.links.new(v, cloud.inputs["Vector"])
    nt.links.new(sweep_v, sweep.inputs["Vector"])
    nt.links.new(v, grain.inputs["Vector"])
    nt.links.new(ramp(nt, cloud.outputs[0], [(.3, (.70, .69, .67)), (.75, (.80, .79, .77)), (.5, (.76, .75, .73))]), b.inputs["Base Color"])
    mix = node(nt, "ShaderNodeMath")
    mix.operation = "MULTIPLY_ADD"
    nt.links.new(sweep.outputs[0], mix.inputs[0])
    mix.inputs[1].default_value = .8
    nt.links.new(grain.outputs[0], mix.inputs[2])
    bump(nt, b, mix.outputs[0], .16, .004)
    return m


def wood(name, dark, light, rough=.4, along=(1, 9, 9)):
    m, nt, b = mat(name, rough)
    oi = nt.nodes.new("ShaderNodeObjectInfo")
    c = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = along
    off = nt.nodes.new("ShaderNodeVectorMath")
    off.operation = "SCALE"
    off.inputs[0].default_value = (40, 23, 11)
    nt.links.new(oi.outputs["Random"], off.inputs["Scale"])
    nt.links.new(c.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(off.outputs[0], mp.inputs["Location"])
    n = node(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=9, Roughness=.62, Distortion=1.1)
    nt.links.new(mp.outputs[0], n.inputs["Vector"])
    mid = tuple((x + y) / 2 for x, y in zip(dark, light))
    col = ramp(nt, n.outputs[0], [(.32, dark), (.68, light), (.5, mid)])
    nt.links.new(col, b.inputs["Base Color"])
    bump(nt, b, n.outputs[0], .12, .003)
    return m


def screen(name, a_col=BLUE, b_col=VIOLET, strength=None, vertical=True):
    """A glowing screen showing a video frame: a soft blue-to-violet picture with a light patch, like a real clip."""
    s = strength if strength is not None else (2.2 if NIGHT else 1.3)
    m, nt, b = mat(name, .18, 0, (.005, .005, .01), coat=1)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, rad(90) if vertical else 0)
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    g = nt.nodes.new("ShaderNodeTexGradient")
    nt.links.new(mp.outputs[0], g.inputs["Vector"])
    blob = node(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=3, Roughness=.5)
    nt.links.new(tc.outputs["Generated"], blob.inputs["Vector"])
    col = ramp(nt, g.outputs[0], [(.0, a_col), (1, b_col)])
    light = ramp(nt, blob.outputs[0], [(.45, (0, 0, 0)), (.75, (1, .92, .85))])
    add = nt.nodes.new("ShaderNodeMix")
    add.data_type, add.blend_type = "RGBA", "SCREEN"
    add.inputs[0].default_value = .55
    nt.links.new(col, add.inputs[6])
    nt.links.new(light, add.inputs[7])
    if s < .01:  # a print or a photo: the picture is its colour, not a glow
        nt.links.new(add.outputs[2], b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = .45
        b.inputs["Coat Weight"].default_value = .3
    else:
        nt.links.new(add.outputs[2], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = s
    return m


OAK = wood("oak", (.36, .22, .12), (.62, .44, .27), .38, (9, 1, 9))
WALNUT = wood("walnut", (.06, .03, .015), (.20, .11, .06), .32, (9, 1, 9))
STEEL = mat("steel", .36, .9, (.05, .05, .055))[0]
BRASS = mat("brass", .26, 1, (.62, .42, .18))[0]
CHROME = mat("chrome", .08, 1, (.80, .82, .88))[0]
ALU = mat("alu", .3, 1, (.62, .63, .66))[0]
INK = mat("ink", .24, 0, (.012, .013, .018), .8)[0]
MATTE = mat("matte-black", .55, 0, (.02, .02, .022))[0]
WHITE = mat("white-plastic", .35, 0, (.82, .82, .80), .3)[0]
PAPER = mat("paper", .9, 0, (.86, .85, .82))[0]
LINE = mat("line", .7, 0, (.03, .03, .035))[0]
FBLUE = mat("frenz-blue", .35, 0, BLUE, .5)[0]
FVIOLET = mat("frenz-violet", .35, 0, VIOLET, .5)[0]
GLASS = mat("glass", .02, 0, (.95, .97, 1), trans=1, ior=1.5)[0]
TERRACOTTA = mat("terracotta", .8, 0, (.45, .20, .10))[0]
CERAMIC = mat("ceramic", .25, 0, (.78, .77, .74), .6)[0]
UI = mat("ui", .4, 0, (.9, .9, .9), 0, 1.8 if NIGHT else 1.1, (1, 1, 1))[0]
UI_BLUE = mat("ui-blue", .4, 0, BLUE, 0, 3 if NIGHT else 2, BLUE)[0]


# ---- Geometry helpers -------------------------------------------------------------
def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def box(size, loc, m, bevel=.004, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments = bevel, 3
    return o


def cyl(r, depth, loc, m, rot=(rad(90), 0, 0), verts=96, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = smooth(bpy.context.object)
    o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments, bv.limit_method = bevel, 3, "ANGLE"
    return o


def sphere(r, loc, m, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r, location=loc)
    o = smooth(bpy.context.object)
    o.scale = scale
    o.data.materials.append(m)
    return o


def torus(major, minor, loc, rot, m):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=160, minor_segments=40, location=loc, rotation=rot)
    o = smooth(bpy.context.object)
    o.data.materials.append(m)
    return o


def tube(points, r, m, smooth_curve=False):
    c = bpy.data.curves.new("tube", "CURVE")
    c.dimensions, c.bevel_depth, c.bevel_resolution = "3D", r, 6
    s = c.splines.new("BEZIER" if smooth_curve else "POLY")
    (s.bezier_points if smooth_curve else s.points).add(len(points) - 1)
    for i, q in enumerate(points):
        if smooth_curve:
            bp = s.bezier_points[i]
            bp.co, bp.handle_left_type, bp.handle_right_type = q, "AUTO", "AUTO"
        else:
            s.points[i].co = (*q, 1)
    o = bpy.data.objects.new("tube", c)
    scene.collection.objects.link(o)
    c.materials.append(m)
    return o


def mesh(verts, faces, m, name="mesh"):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def peg(x, z, length=.12, m=BRASS):
    tube([(x, 0, z), (x, -length, z)], .011, m)
    cyl(.018, .01, (x, -length, z), m)


def shelf(x, z, width, depth=.26, m=None):
    """A floating oak shelf; returns the top surface height."""
    box((width, depth, .04), (x, -depth / 2, z), m or OAK, .005)
    return z + .02


def area(loc, target, size, power, colour=(1, 1, 1), size_y=None):
    l = bpy.data.lights.new("area", "AREA")
    l.size, l.energy, l.color = size, power, colour
    if size_y:
        l.shape, l.size_y = "RECTANGLE", size_y
    o = bpy.data.objects.new("area", l)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


# ---- Things that appear in several scenes ---------------------------------------
def phone(x, y, z, tilt=-8, w=.085, h=.18, scr=None, ui=True, spin=0):
    """A phone standing on its lower edge at (x, y, z), leaning back by `tilt` degrees; its screen faces the camera."""
    rot = (rad(tilt), 0, rad(spin))
    c = (x, y, z + h / 2)
    box((w, .009, h), c, INK, .008, rot)
    sm = scr or screen(f"phone-screen-{x:.2f}")
    face = box((w - .008, .001, h - .01), (x, y - .0052, z + h / 2), sm, 0, rot)
    if ui:  # a progress bar and the download button near the bottom of the screen
        box((w * .62, .0005, .0035), (x - w * .06, y - .0062, z + h * .16), UI, 0, rot)
        box((w * .38, .0005, .0035), (x - w * .18, y - .0064, z + h * .16), UI_BLUE, 0, rot)
        cyl(.007, .001, (x + w * .33, y - .0062, z + h * .16), UI_BLUE, (rad(90 + tilt), 0, rad(spin)), 32)
    cyl(.0055, .002, (x - w * .3, y - .0055, z + h * .92), MATTE, (rad(90 + tilt), 0, rad(spin)), 24)  # camera dot
    return face


def stand(x, y, z, m=WALNUT):
    """A small wooden phone stand: a block with a slot."""
    box((.11, .07, .025), (x, y, z + .0125), m, .006)
    box((.11, .012, .05), (x, y + .025, z + .045), m, .004, (rad(-10), 0, 0))


def headphones(x, y, z, rot=(0, 0, 0), hang=False):
    """Over-ear headphones: a padded band and two cups."""
    from mathutils import Euler
    e = Euler(rot)
    def at(p):
        v = Vector(p)
        v.rotate(e)
        return (x + v.x, y + v.y, z + v.z)
    band = tube([at((-.085, 0, 0)), at((-.09, 0, .09)), at((0, 0, .135)), at((.09, 0, .09)), at((.085, 0, 0))], .011, MATTE, True)
    for s in (-1, 1):
        cup = cyl(.048, .038, at((s * .088, 0, -.01)), MATTE, (rot[0], rad(90) + rot[1], rot[2]), 64, .006)
        cushion = torus(.04, .013, at((s * .067, 0, -.01)), (rot[0], rad(90) + rot[1], rot[2]), mat("leather", .55, 0, (.03, .03, .035))[0])
        ring = torus(.049, .003, at((s * .107, 0, -.01)), (rot[0], rad(90) + rot[1], rot[2]), FBLUE if s > 0 else BRASS)


def prints(x, z, n, lean=8, colours=None):
    """A small stack of instant photo prints leaning on the wall."""
    cols = colours or [(BLUE, VIOLET), ((.6, .3, .1), (.1, .2, .5)), ((.15, .4, .2), (.9, .7, .3))]
    for i in range(n):
        dx = i * .035
        rot = (rad(-lean - i * 2), 0, rad(rnd.uniform(-4, 4)))
        y = -.03 - i * .006
        box((.088, .002, .107), (x + dx, y, z + .053), PAPER, .001, rot)
        ca, cb = cols[i % len(cols)]
        img = screen(f"print-{x:.2f}-{i}", ca, cb, .0001, False)
        box((.076, .0005, .074), (x + dx, y - .0015, z + .062), img, 0, rot)


def leaf_mat():
    """Leaf green with darker banding along the blade and a waxy sheen."""
    m, nt, b = mat("leaf", .38, 0, (.06, .16, .05), .25)
    c = nt.nodes.new("ShaderNodeTexCoord")
    w = node(nt, "ShaderNodeTexWave", Scale=5, Distortion=6, Detail=4)
    w.bands_direction = "Z"
    nt.links.new(c.outputs["Object"], w.inputs["Vector"])
    nt.links.new(ramp(nt, w.outputs[1], [(.3, (.045, .12, .04)), (.8, (.08, .2, .065))]), b.inputs["Base Color"])
    b.inputs["Subsurface Weight"].default_value = .15
    return m


LEAF = leaf_mat()


def blade(base, ang, length, width, bend, twist):
    """One leaf: a tapered blade rising from `base`, arching outward by `bend`, turning by `twist` along its length."""
    n = 14
    verts, faces = [], []
    out = Vector((math.cos(ang), math.sin(ang) * .6, 0))
    for i in range(n + 1):
        t = i / n
        p = Vector(base) + Vector((0, 0, length * t)) + out * (bend * t * t * length)
        wdt = width * (math.sin(math.pi * min(1, t * 1.05 + .02)) ** .55) * (1 - .35 * t)
        side = Vector((-math.sin(ang), math.cos(ang) * .6, 0)).normalized()
        side.rotate(__import__("mathutils").Quaternion((0, 0, 1), twist * t))
        verts += [tuple(p - side * wdt / 2), tuple(p + side * wdt / 2 + Vector((0, -.004 * math.sin(math.pi * t), 0)))]
        if i:
            k = 2 * i
            faces.append((k - 2, k - 1, k + 1, k))
    o = mesh(verts, faces, LEAF, "leaf")
    sol = o.modifiers.new("s", "SOLIDIFY")
    sol.thickness = .0015
    sub = o.modifiers.new("sub", "SUBSURF")
    sub.levels = sub.render_levels = 1
    smooth(o)
    return o


def plant(x, z, h=.32, pot_r=.06):
    """A potted snake plant: a ribbed terracotta pot, dark soil, upright tapered blades that arch and twist."""
    cyl(pot_r, .1, (x, -.12, z + .05), TERRACOTTA, (0, 0, 0), 64, .004)
    torus(pot_r * 1.02, .006, (x, -.12, z + .096), (0, 0, 0), TERRACOTTA)
    cyl(pot_r * .93, .005, (x, -.12, z + .094), mat("soil", 1, 0, (.04, .025, .015))[0], (0, 0, 0), 48)
    for i in range(11):
        ang = rad(i * 33 + rnd.uniform(-12, 12))
        r = rnd.uniform(0, pot_r * .5)
        base = (x + math.cos(ang) * r, -.12 + math.sin(ang) * r * .6, z + .09)
        blade(base, ang, h * rnd.uniform(.55, 1.0), rnd.uniform(.022, .034), rnd.uniform(.05, .32), rad(rnd.uniform(-50, 50)))


def book(x, z, w, h, d, m, lie=False):
    if lie:
        box((h, d, w), (x, -.14, z + w / 2), m, .003)
        box((h - .01, d - .008, w * .8), (x + .004, -.14, z + w / 2), PAPER, 0)
    else:
        box((w, d, h), (x, -.14, z + h / 2), m, .003)


# ---- The room: the wall at y = 0, the camera on the negative side -----------------
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 1.5), rotation=(rad(90), 0, 0))
wall = bpy.context.object
wall.scale = (14, 9, 1)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
wall.data.materials.append(plaster())
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, -6, -2.8))  # an unseen floor so light bounces warm
floor = bpy.context.object
floor.data.materials.append(mat("floor", .6, 0, (.42, .30, .2))[0])
floor.visible_camera = False

world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
hidden = mat("shade", 1, 0, (.3, .3, .3))[0]


def unseen(o):
    o.visible_camera = False
    o.visible_glossy = False
    return o


if NIGHT:
    # After dark: the Frenz blue from the left, violet from the right, a warm spot on the scene (spot() below).
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.12, .16, .5, 1), .008
    area((-3.6, -2.6, 2.4), (-.8, 0, 1.3), 2.6, 12, (.25, .40, 1), 1.6)
    area((3.6, -2.0, 2.6), (.9, 0, 1.4), 1.4, 18, (.55, .28, 1))
else:
    # Morning sun through a paned window out of frame to the left, and a plant on its sill.
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle, sun.color = 4.4, rad(1.4), (1, .90, .76)
    so = bpy.data.objects.new("sun", sun)
    direction = Vector((.78, .9, -.48))
    so.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(so)
    sx = -4.6

    def blind(y0, y1, z0, z1):
        unseen(box((.04, y1 - y0, z1 - z0), (sx, (y0 + y1) / 2, (z0 + z1) / 2), hidden, 0))

    t = sx / direction.x
    cy, cz = t * direction.y, 1.55 - (-t) * direction.z
    W, Hh = 4.4, 2.8
    blind(-30, cy - W / 2, -2, 14); blind(cy + W / 2, 20, -2, 14)
    blind(cy - W / 2, cy + W / 2, -2, cz - Hh / 2); blind(cy - W / 2, cy + W / 2, cz + Hh / 2, 14)
    for k in (-1 / 6, 1 / 6):
        blind(cy + W * k - .03, cy + W * k + .03, -2, 14)
    blind(cy - W / 2, cy + W / 2, cz - .03, cz + .03)
    # leaves on the sill: their shadows fall softly across the wall
    for i in range(46):
        ly = cy + rnd.uniform(-1.6, .4)
        lz = cz - Hh / 2 + rnd.uniform(.1, 1.3)
        leaf = box((.02, rnd.uniform(.16, .3), rnd.uniform(.05, .09)), (sx + .5 + rnd.uniform(-.2, .2), ly, lz), hidden, 0, (rad(rnd.uniform(-60, 60)), rad(rnd.uniform(-30, 30)), 0))
        unseen(leaf)
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.78, .86, 1, 1), .28
    area((-3.0, -3.6, 2.6), (0, 0, 1.3), 3.0, 120, (.9, .95, 1), 2.4)
    area((3.0, -3.2, 3.0), (.3, 0, 1.2), 2.0, 70, (1, .93, .84))

X = .50  # the scene's centre, right of the type


def spot(target, power=38, colour=(1, .80, .56)):
    """A small warm spot from the ceiling, so the scene reads at night."""
    if not NIGHT:
        return
    l = bpy.data.lights.new("spot", "SPOT")
    l.energy, l.color, l.spot_size, l.spot_blend, l.shadow_soft_size = power, colour, rad(40), .65, .06
    o = bpy.data.objects.new("spot", l)
    o.location = (target[0] - .2, -1.7, 3.4)
    o.rotation_euler = (Vector(target) - Vector(o.location)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


CENTRE_Z = 1.42  # where the scene's middle sits (the tall camera frames it near the top)

# ---- The scenes ------------------------------------------------------------------
if SHOT == "home":
    # Any link, saved: a phone on a walnut stand saving a video, headphones (audio) and instant prints (photos).
    top = shelf(X, 1.22, 1.16)
    stand(X + .02, -.13, top)
    phone(X + .02, -.12, top + .022, -10, .1, .21)
    headphones(X - .36, -.12, top + .05, (0, 0, rad(-12)))
    prints(X + .28, top, 3)
    plant(X + .5, top, .28, .05)
    spot((X, 0, top + .15))
elif SHOT == "guides":
    # Step by step: an open notebook with numbered steps, a pen, and a pinned card above.
    top = shelf(X, 1.18, 1.1)
    for s in (-1, 1):  # the open notebook on a walnut book rest: its two pages a shallow V, the spine behind
        box((.2, .006, .27), (X + s * .098, -.1 - .018, top + .15), PAPER, .001, (rad(-14), 0, rad(s * 10)))
        box((.205, .004, .275), (X + s * .1, -.09 - .018, top + .148), mat("cover", .5, 0, (.05, .09, .3))[0], .002, (rad(-14), 0, rad(s * 10)))
    box((.44, .05, .02), (X, -.15, top + .03), WALNUT, .004)
    box((.44, .012, .2), (X, -.06, top + .11), WALNUT, .004, (rad(-14), 0, 0))
    for s in (-1, 1):
        for i in range(4):
            zz = top + .22 - i * .05
            yy = -.124 - (zz - top - .15) * .25 - s * .0
            cyl(.009, .001, (X + s * .1 - .062, yy - abs(s) * .012, zz), FBLUE, (rad(76), 0, rad(s * 10)), 32)
            box((.1, .0008, .004), (X + s * .1 + .012, yy - .01, zz + .004), LINE, 0, (rad(-14), 0, rad(s * 10)))
            box((.075, .0008, .003), (X + s * .1 - .001, yy - .01, zz - .008), LINE, 0, (rad(-14), 0, rad(s * 10)))
    cyl(.006, .16, (X + .05, -.2, top + .006), BRASS, (0, rad(90), rad(20)))
    peg(X + .32, 1.78, .03)
    box((.16, .003, .11), (X + .32, -.035, 1.71), PAPER, .001, (0, rad(4), 0))
    box((.1, .001, .012), (X + .31, -.037, 1.73), FBLUE, 0, (0, rad(4), 0))
    plant(X - .42, top, .34)
    spot((X, 0, top + .2))
elif SHOT == "tiktok":
    # Short videos: a phone on a mini tripod in front of a glowing ring light.
    top = shelf(X, 1.12, 1.0)
    rx, rz = X + .06, top + .42
    torus(.2, .022, (rx, -.05, rz), (rad(90), 0, 0), mat("ring", .3, 0, (1, 1, 1), 0, 3.2 if NIGHT else 1.6, (1, .96, .9))[0])
    tube([(rx, -.05, top), (rx, -.05, rz - .2)], .008, STEEL)
    for ang in (0, 120, 240):  # the tripod
        tube([(X, -.15, top + .11), (X + math.cos(rad(ang)) * .07, -.15 + math.sin(rad(ang)) * .05, top)], .004, STEEL)
    cyl(.012, .03, (X, -.15, top + .12), STEEL, (0, 0, 0))
    phone(X, -.155, top + .135, -4, .09, .19)
    prints(X - .4, top, 2)
    spot((X, 0, top + .3), 40)
elif SHOT == "instagram":
    # Photos and Reels: an instant camera on the shelf, prints pegged on a line above.
    top = shelf(X, 1.08, 1.04)
    cx = X - .08
    box((.22, .13, .15), (cx, -.13, top + .075), WHITE, .02)
    box((.22, .131, .03), (cx, -.13, top + .14), FBLUE, .01)
    cyl(.05, .04, (cx, -.205, top + .07), MATTE, bevel=.006)
    cyl(.034, .045, (cx, -.21, top + .07), GLASS)
    torus(.045, .004, (cx, -.228, top + .07), (rad(90), 0, 0), CHROME)
    box((.04, .005, .025), (cx + .07, -.196, top + .12), MATTE, .003)
    cyl(.009, .01, (cx - .085, -.198, top + .12), mat("red", .3, 0, (.7, .05, .03))[0])
    tube([(X - .45, -.01, 1.75), (X, -.02, 1.69), (X + .45, -.01, 1.75)], .0015, mat("string", .9, 0, (.7, .65, .55))[0], True)
    for i, (px, pz) in enumerate(((X - .3, 1.63), (X - .05, 1.6), (X + .2, 1.62))):
        rot = (0, rad(rnd.uniform(-5, 5)), 0)
        box((.11, .002, .135), (px, -.025, pz), PAPER, .001, rot)
        box((.096, .0005, .096), (px, -.0265, pz + .01), screen(f"ig-{i}", [BLUE, (.7, .3, .1), (.1, .4, .2)][i], [VIOLET, (.2, .1, .5), (.9, .7, .3)][i], .0001, False), 0, rot)
        box((.012, .012, .04), (px, -.03, pz + .075), OAK, .002)  # the wooden peg
    phone(X + .28, -.1, top, -12, .085, .18)
    spot((X, 0, 1.4))
elif SHOT == "snapchat":
    # Stories that disappear: a phone showing a Story, an hourglass running beside it.
    top = shelf(X, 1.16, 1.0)
    face = phone(X - .1, -.1, top, -12, .1, .21, ui=False)
    for i in range(5):  # the Story's segment bars along the top of the screen
        box((.015, .0005, .002), (X - .1 - .04 + i * .018, -.1 - .0062 + .21 * .94 * math.sin(rad(12)) * 0, top + .21 * .94), UI if i < 2 else mat(f"bar{i}", .4, 0, (.5, .5, .5), 0, .5, (.6, .6, .6))[0], 0, (rad(-12), 0, 0))
    hx = X + .18
    for s in (1, -1):
        cyl(.06, .015, (hx, -.12, top + .0075 + (s + 1) / 2 * .26), WALNUT, (0, 0, 0), 64, .003)
    for ang in (45, 135, 225, 315):
        tube([(hx + math.cos(rad(ang)) * .05, -.12 + math.sin(rad(ang)) * .05, top + .015), (hx + math.cos(rad(ang)) * .05, -.12 + math.sin(rad(ang)) * .05, top + .255)], .004, BRASS)
    bulb = sphere(.045, (hx, -.12, top + .19), GLASS, (1, 1, 1.25))
    bulb2 = sphere(.045, (hx, -.12, top + .08), GLASS, (1, 1, 1.25))
    sand = mat("sand", .9, 0, (.75, .55, .3))[0]
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=.038, radius2=0, depth=.045, location=(hx, -.12, top + .05))
    bpy.context.object.data.materials.append(sand)
    cyl(.0018, .1, (hx, -.12, top + .1), sand, (0, 0, 0), 12)
    plant(X - .42, top, .3)
    spot((X, 0, top + .15))
elif SHOT == "facebook":
    # Family videos: a tablet on a stand playing a clip, framed photos beside it.
    top = shelf(X, 1.14, 1.12)
    tx = X - .05
    rot = (rad(-10), 0, 0)
    box((.34, .012, .24), (tx, -.1, top + .14), INK, .01, rot)
    box((.32, .001, .22), (tx, -.1065, top + .14), screen("tab", BLUE, VIOLET, None, False), 0, rot)
    bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=.03, depth=.002, location=(tx, -.109, top + .14), rotation=(rad(80), rad(90), 0))
    bpy.context.object.data.materials.append(UI)
    box((.26, .0005, .004), (tx, -.109, top + .045), UI, 0, rot)
    box((.1, .0005, .004), (tx - .08, -.1095, top + .045), UI_BLUE, 0, rot)
    box((.2, .08, .02), (tx, -.12, top + .01), WALNUT, .004)
    for i, (fx, w, h) in enumerate(((X + .3, .14, .18), (X + .44, .1, .13))):
        box((w, .02, h), (fx, -.1, top + h / 2 + .002), BRASS if i else WALNUT, .004, (rad(-8), 0, 0))
        box((w - .03, .0005, h - .03), (fx, -.111, top + h / 2 + .002), screen(f"fb{i}", [(.6, .3, .15), BLUE][i], [(.15, .3, .5), VIOLET][i], .0001, False), 0, (rad(-8), 0, 0))
    plant(X - .44, top, .3)
    spot((X, 0, top + .15))
elif SHOT == "posts":
    # Posts and news: a folded newspaper, a phone on top playing the post's video, a cup of coffee.
    top = shelf(X, 1.16, 1.06)
    for i in range(4):
        box((.36, .24, .006), (X - .05 + i * .004, -.14, top + .003 + i * .006), PAPER, .002, (0, 0, rad(-4 + i)))
    for j in range(9):
        box((.14 if j % 3 else .3, .002, .006), (X - .1 + (j % 3 == 0) * .07, -.24 + j * .021, top + .0265), LINE, 0, (rad(90), 0, rad(-1)))
    phone(X + .1, -.06, top + .025, -14, .09, .19)
    cx = X - .38
    cyl(.045, .09, (cx, -.13, top + .045), CERAMIC, (0, 0, 0), 64, .004)
    torus(.03, .008, (cx + .05, -.13, top + .05), (rad(90), 0, 0), CERAMIC)
    cyl(.041, .002, (cx, -.13, top + .085), mat("coffee", .1, 0, (.05, .025, .01))[0], (0, 0, 0), 48)
    spot((X, 0, top + .15))
elif SHOT == "pinterest":
    # Ideas worth keeping: a cork board with pinned pictures and Frenz-coloured pins.
    m, nt, b = mat("cork", .9, 0, (.45, .30, .17))
    n = node(nt, "ShaderNodeTexNoise", Scale=140, Detail=6, Roughness=.7)
    nt.links.new(ramp(nt, n.outputs[0], [(.35, (.25, .15, .07)), (.65, (.55, .38, .22))]), b.inputs["Base Color"])
    bump(nt, b, n.outputs[0], .4, .002)
    z = 1.44
    box((.9, .03, .64), (X, .0, z), OAK, .006)
    box((.84, .01, .58), (X, -.019, z), m, .002)
    cards = [(-.27, .1, .2, .26), (-.03, .14, .18, .2), (.2, .08, .22, .3), (-.2, -.17, .24, .16), (.04, -.13, .16, .2), (.27, -.18, .14, .14)]
    for i, (dx, dz, w, h) in enumerate(cards):
        rot = (0, rad(rnd.uniform(-4, 4)), 0)
        box((w, .002, h), (X + dx, -.022, z + dz), PAPER, .001, rot)
        box((w - .02, .0005, h - .02), (X + dx, -.0235, z + dz), screen(f"pin{i}", [BLUE, (.6, .3, .1), (.1, .35, .2), VIOLET, (.8, .6, .3), (.2, .2, .5)][i], [VIOLET, (.9, .6, .3), (.6, .7, .3), BLUE, (.5, .2, .1), (.7, .4, .6)][i], .0001, False), 0, rot)
        sphere(.011, (X + dx, -.03, z + dz + h / 2 - .02), FBLUE if i % 2 else FVIOLET)
    spot((X, 0, z), 70)
elif SHOT == "telegram":
    # Sent and saved: paper planes, one resting on the shelf, one flying on a thread; a phone receiving.
    top = shelf(X, 1.12, 1.0)
    def plane(px, py, pz, s, rot, m):
        # nose at -y; wings fold up from the keel line; the keel hangs under it
        v = [(0, -.6, 0), (-.30, .32, .05), (0, .32, 0), (.30, .32, .05), (0, .32, -.09), (-.05, .32, .01), (.05, .32, .01)]
        f = [(0, 1, 5), (0, 5, 2), (0, 2, 6), (0, 6, 3), (0, 2, 4)]
        o = mesh(v, f, m, "plane")
        sol = o.modifiers.new("s", "SOLIDIFY")
        sol.thickness = .004
        o.location, o.scale, o.rotation_euler = (px, py, pz), (s, s, s), rot
        return o
    plane(X - .2, -.13, top + .02, .26, (0, 0, rad(-118)), PAPER)
    plane(X + .06, -.2, 1.68, .24, (rad(8), rad(-12), rad(-128)), mat("plane-blue", .8, 0, (.55, .62, .95))[0])
    tube([(X + .08, -.18, 1.7), (X + .08, -.18, 2.4)], .0006, mat("thread", .9, 0, (.8, .8, .8))[0])
    phone(X + .32, -.1, top, -12, .085, .18)
    spot((X, 0, 1.35))
elif SHOT == "video":
    # Films and clips: a clapperboard, a film can and a reel on the shelf.
    top = shelf(X, 1.14, 1.06)
    cx = X - .12
    rot = (rad(-8), 0, rad(6))
    box((.3, .015, .22), (cx, -.1, top + .11), MATTE, .004, rot)
    for i in range(5):
        box((.022, .002, .23), (cx - .12 + i * .06, -.09, top + .245), WHITE, 0, (rad(-8), rad(60), rad(6)))
    box((.3, .016, .035), (cx, -.1, top + .245), MATTE, .003, (rad(-8), rad(-14), rad(6)))
    for j in range(4):
        box((.24, .0005, .003), (cx, -.109, top + .16 - j * .04), UI, 0, rot)
    fx = X + .26
    cyl(.14, .03, (fx, -.1, top + .14), ALU, (rad(80), 0, 0), 96, .004)
    for ang in range(0, 360, 60):
        cyl(.03, .032, (fx + math.cos(rad(ang)) * .075, -.1, top + .14 + math.sin(rad(ang)) * .075), MATTE, (rad(80), 0, 0), 32)
    cyl(.02, .034, (fx, -.1, top + .14), MATTE, (rad(80), 0, 0), 32)
    cyl(.1, .03, (fx + .2, -.15, top + .015), mat("can", .35, .9, (.3, .3, .32))[0], (0, 0, 0), 96, .004)
    spot((X, 0, top + .15))
elif SHOT == "clipping":
    # Clip and edit: a monitor on a stand showing a timeline, a controller and headphones.
    top = shelf(X, 1.06, 1.16)
    mx = X - .02
    box((.56, .02, .33), (mx, -.07, top + .27), INK, .006)
    box((.54, .001, .31), (mx, -.081, top + .27), screen("monitor", (.01, .015, .04), (.02, .02, .06), None, False), 0)
    box((.26, .0005, .14), (mx, -.0825, top + .335), screen("preview", BLUE, VIOLET, None, False), 0)
    for r_, (ox, w, m) in enumerate(((-.2, .22, UI_BLUE), (.06, .18, mat("ui-v", .4, 0, VIOLET, 0, 3 if NIGHT else 2, VIOLET)[0]), (-.12, .3, UI))):
        box((w, .0005, .014), (mx + ox + w / 2 - .02, -.0825, top + .215 - r_ * .022), m, 0)
    box((.004, .0005, .09), (mx + .02, -.083, top + .2), mat("head", .4, 0, (1, .3, .2), 0, 3, (1, .3, .2))[0], 0)
    tube([(mx, -.07, top + .1), (mx, -.07, top)], .012, ALU)
    box((.16, .1, .008), (mx, -.1, top + .004), ALU, .003)
    gx = X - .02
    g = sphere(.06, (gx, -.22, top + .025), MATTE, (1.3, .7, .35))
    for s in (-1, 1):
        sphere(.04, (gx + s * .07, -.21, top + .02), MATTE, (1, 1.2, .5))
    for s in (-1, 1):
        cyl(.012, .01, (gx + s * .035, -.24, top + .045), STEEL, (0, 0, 0), 32)
    peg(X + .44, 1.62, .1)
    headphones(X + .44, -.08, 1.47, (0, 0, 0))
    spot((X, 0, top + .25))
elif SHOT == "devices":
    # On any device: a laptop, a tablet and a phone, each saving the same video.
    top = shelf(X, 1.12, 1.24)
    lx, W, H = X - .2, .5, .32
    tilt = (rad(-14), 0, 0)
    box((W, .34, .016), (lx, -.15, top + .008), ALU, .004)
    box((W * .9, .22, .001), (lx, -.17, top + .0165), INK, 0)
    box((W, .012, H), (lx, -.02, top + .016 + H / 2), ALU, .004, tilt)
    box((W - .03, .001, H - .03), (lx, -.0275, top + .016 + H / 2), screen("laptop", BLUE, VIOLET, None, False), 0, tilt)
    box((W * .5, .0005, .006), (lx, -.0305, top + .06), UI_BLUE, 0, tilt)
    tx = X + .2
    rot = (rad(-10), 0, 0)
    box((.2, .01, .27), (tx, -.06, top + .135), INK, .008, rot)
    box((.185, .001, .255), (tx, -.0655, top + .135), screen("tablet", BLUE, VIOLET), 0, rot)
    box((.1, .0005, .005), (tx, -.0675, top + .04), UI_BLUE, 0, rot)
    phone(X + .43, -.08, top, -12, .08, .17)
    spot((X, 0, top + .2))
elif SHOT == "formats":
    # Every format: a film reel (MP4), a cassette (audio) and photo prints.
    top = shelf(X, 1.14, 1.12)
    fx = X - .24
    for s in (-1, 1):
        cyl(.13, .006, (fx, -.13 + s * .022, top + .135), ALU, (rad(90), 0, 0), 96, .002)
    cyl(.1, .04, (fx, -.13, top + .135), mat("film", .3, 0, (.04, .03, .02))[0], (rad(90), 0, 0), 96)
    cyl(.025, .05, (fx, -.13, top + .135), STEEL, (rad(90), 0, 0), 32)
    for ang in range(0, 360, 60):
        cyl(.022, .052, (fx + math.cos(rad(ang)) * .07, -.13, top + .135 + math.sin(rad(ang)) * .07), mat("reel-hole", .6, 0, (.6, .6, .6))[0], (rad(90), 0, 0), 32)
    tube([(fx + .09, -.11, top + .06), (fx + .14, -.12, top + .01), (fx + .26, -.16, top + .004)], .0012, mat("film-strip", .3, 0, (.06, .04, .02))[0], True)
    cx = X + .1
    rot = (rad(-12), 0, 0)
    box((.2, .025, .125), (cx, -.08, top + .065), mat("cassette", .25, 0, (.03, .03, .035), .6)[0], .006, rot)
    box((.17, .001, .085), (cx, -.0935, top + .072), PAPER, 0, rot)
    box((.17, .0012, .014), (cx, -.0945, top + .1), FBLUE, 0, rot)
    box((.1, .0013, .028), (cx, -.0948, top + .062), mat("window", .1, 0, (.05, .05, .06))[0], .002, rot)
    for s in (-1, 1):
        torus(.0095, .0028, (cx + s * .032, -.0958, top + .062), (rad(78), 0, 0), WHITE)
    box((.12, .02, .02), (cx, -.085, top + .012), mat("cassette-foot", .3, 0, (.05, .05, .06))[0], .004, rot)
    prints(X + .32, top, 3)
    spot((X, 0, top + .15))
elif SHOT == "everyday":
    # Kept for later: headphones on a peg, a cookbook, a small dumbbell and a phone playing a video.
    top = shelf(X, 1.1, 1.18)
    peg(X - .38, 1.64, .1)
    headphones(X - .38, -.08, 1.49, (0, 0, 0))
    book(X - .12, top, .05, .26, .2, mat("cookbook", .6, 0, (.55, .18, .08))[0])
    book(X - .065, top, .04, .24, .19, FBLUE)
    book(X - .02, top, .045, .27, .2, PAPER)
    stand(X + .14, -.13, top)
    phone(X + .14, -.12, top + .022, -10, .09, .19)
    db = X + .38
    cyl(.012, .14, (db, -.14, top + .03), CHROME, (0, rad(90), 0), 32)
    for s in (-1, 1):
        cyl(.03, .04, (db + s * .055, -.14, top + .03), mat("weight", .5, 0, (.06, .06, .07))[0], (0, rad(90), 0), 6, .004)
    plant(X + .52, top, .26, .045)
    spot((X, 0, top + .2))
elif SHOT == "help":
    # Safe, private and linked: a brass chain from a peg ending in a padlock, a key on its own peg.
    z0 = 1.86
    peg(X - .1, z0, .08)
    for i in range(9):
        torus(.026, .006, (X - .1, -.08, z0 - .03 - i * .041), (rad(90), rad(90 * (i % 2)), 0), BRASS)
    pz = z0 - .45
    box((.13, .045, .12), (X - .1, -.08, pz - .06), BRASS, .012)
    torus(.045, .009, (X - .1, -.08, pz + .01), (rad(90), 0, 0), CHROME)
    cyl(.008, .005, (X - .1, -.104, pz - .065), MATTE, verts=24)
    peg(X + .24, 1.7, .06)
    torus(.022, .003, (X + .24, -.06, 1.68), (rad(90), 0, 0), CHROME)
    torus(.024, .007, (X + .24, -.062, 1.63), (rad(90), 0, 0), BRASS)
    box((.012, .006, .1), (X + .24, -.062, 1.56), BRASS, .002)
    for k in range(3):
        box((.016, .006, .008), (X + .25, -.062, 1.525 + k * .018), BRASS, .001)
    top = shelf(X + .05, 1.02, .8)
    phone(X + .1, -.1, top, -12, .085, .18)
    plant(X - .26, top, .26, .05)
    spot((X, 0, 1.4))
    CENTRE_Z = 1.48
else:
    raise SystemExit(f"unknown scene {SHOT}")

# ---- Camera and render ---------------------------------------------------------------
c = bpy.data.cameras.new("cam")
o = bpy.data.objects.new("cam", c)
scene.collection.objects.link(o)
scene.camera = o
r = scene.render
if CAM == "wide":
    # the scene at about three quarters across, the wall on the left for the type
    # 2.1 m of wall across the frame: the scene's middle at about 66 %, whole, with room to its right
    c.lens = 44
    cx = X - .33
    loc, tgt = (cx, -2.62, CENTRE_Z + .02), (cx, 0, CENTRE_Z)
    r.resolution_x, r.resolution_y = 2400, 1200
else:
    # phones: the scene in the top third, the wall below for the type and the paste box
    # 1.25 m of wall across: the shelf fills the width, its middle about a quarter of the way down
    c.lens = 40
    loc, tgt = (X - .02, -2.2, CENTRE_Z - .38), (X - .02, 0, CENTRE_Z - .45)
    r.resolution_x, r.resolution_y = 1000, 1600
o.location = loc
o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
r.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Base Contrast" if not NIGHT else "AgX - Medium High Contrast"
scene.view_settings.exposure = .7 if not NIGHT else 0
r.resolution_percentage = int(100 * SCALE)
r.image_settings.file_format = "PNG"
r.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED", OUT)
