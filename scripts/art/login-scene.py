# The sign-in page's scene (owner, 2026-12-12): "a realistic office lamp on a table with a window at the background …
# one Frenzsave logo in 3D that rotates slowly … medias icons and chatting [bubbles] coming in to the lamp table —
# downloading, chatting and creating".
#
# 2026-12-13 (owner): "make the logo to be standstill, and make it more realistic and more quality and color, same for
# the background lamp and others" — the logo stands still (rendered INTO the room, no turning loop), turned a little so
# its depth shows; real wood grain with a satin finish (no mirror), a plaster wall, a sky with no box city, a detailed
# Frenz-blue enamel lamp with a rolled rim, white enamel inside, brass joints and a cable; a marble plinth.
#
# A writing desk under an articulated office lamp, a tall window behind it, the Frenz F — extruded from the real logo,
# its colours on its face — standing on a small stone plinth in the lamp's pool of light. Seen from a seated eye a
# little above the desk: window and lamp in the top third, the desk below, its near edge soft (depth of field) so the
# page's buttons read over it. day = the light theme (soft daylight, white oak); night = the dark theme (dusk outside,
# walnut, the lamp the main light).
#
#   blender -b --factory-startup -P scripts/art/login-scene.py -- scene <out.png> <day|night> [scale] [samples]
#   (the page uses `scene` only since the logo stands still, 2026-12-13 — then node scripts/art/login-encode.mjs <folder>;
#    spin and plate are kept for a turning version, unused)
#   blender -b --factory-startup -P scripts/art/login-scene.py -- spin <out-dir> <day|night> [scale] [samples] [frames]
#       the logo turning: only the square around it, every frame (the page lays it over the still exactly)
#   blender -b --factory-startup -P scripts/art/login-scene.py -- plate <out.png> <day|night> [scale] [samples]   the room without the logo
#   blender -b --factory-startup -P scripts/art/login-scene.py -- probe x <day|night>   → where the logo box sits
import bpy, math, random, sys
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

a = sys.argv[sys.argv.index("--") + 1:]
MODE, OUT, MOOD = a[:3]
SCALE = float(a[3]) if len(a) > 3 else 1
SAMPLES = int(a[4]) if len(a) > 4 else 64
FRAMES = int(a[5]) if len(a) > 5 else 288
NIGHT = MOOD == "night"
LOGO_SVG = "C:/Users/u/OneDrive/Documents/svideodownload/scripts/art/frenz-logo-outline.svg"
LOGO_PNG = "C:/Users/u/OneDrive/Documents/svideodownload/public/brand/frenz-logo.png"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = random.Random(3)
rad = math.radians


# ---- Materials ----------------------------------------------------------------------
def mat(name, rough=.5, metal=0, colour=(.5, .5, .5), coat=0, glow=0, glow_colour=None, trans=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Transmission Weight"].default_value = trans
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


def wood(name, dark, light, rough=.42, along=(1, 9, 1)):
    """Real grain: growth rings (a wave texture bent by noise) over fine fibres, a satin lacquer that blurs what it
    reflects — a desk, not a mirror."""
    m, nt, b = mat(name, rough, 0, dark, .22)
    b.inputs["Coat Roughness"].default_value = .22
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = along
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    rings = nt.nodes.new("ShaderNodeTexWave")
    rings.wave_type, rings.bands_direction = "BANDS", "X"
    for k, v in (("Scale", 3.2), ("Distortion", 7.5), ("Detail", 6), ("Detail Scale", 1.6), ("Detail Roughness", .6)):
        rings.inputs[k].default_value = v
    nt.links.new(mp.outputs[0], rings.inputs["Vector"])
    fib = nt.nodes.new("ShaderNodeMapping")
    fib.inputs["Scale"].default_value = (40, 900, 40)
    nt.links.new(tc.outputs["Object"], fib.inputs["Vector"])
    fn = node(nt, "ShaderNodeTexNoise", Scale=1.5, Detail=8, Roughness=.7)
    nt.links.new(fib.outputs[0], fn.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "FLOAT"
    mix.inputs["Factor"].default_value = .28
    nt.links.new(rings.outputs["Fac"], mix.inputs["A"])
    nt.links.new(fn.outputs[0], mix.inputs["B"])
    mid = tuple((x + y) / 2 for x, y in zip(dark, light))
    nt.links.new(ramp(nt, mix.outputs["Result"], [(.18, dark), (.82, light), (.5, mid)]), b.inputs["Base Color"])
    rr = nt.nodes.new("ShaderNodeMapRange")
    rr.inputs["To Min"].default_value, rr.inputs["To Max"].default_value = rough - .08, rough + .12
    nt.links.new(fn.outputs[0], rr.inputs["Value"])
    nt.links.new(rr.outputs[0], b.inputs["Roughness"])
    bp = node(nt, "ShaderNodeBump", Strength=.12, Distance=.0004)
    nt.links.new(mix.outputs["Result"], bp.inputs["Height"])
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return m


def plaster(name, colour):
    """A painted plaster wall: a faint mottle and a fine bump, so the light rakes across it."""
    m, nt, b = mat(name, .88, 0, colour)
    n = node(nt, "ShaderNodeTexNoise", Scale=38, Detail=10, Roughness=.65)
    lo = tuple(c * .93 for c in colour)
    nt.links.new(ramp(nt, n.outputs[0], [(.35, lo), (.7, colour)]), b.inputs["Base Color"])
    bp = node(nt, "ShaderNodeBump", Strength=.05, Distance=.002)
    nt.links.new(n.outputs[0], bp.inputs["Height"])
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return m


def marble(name, base, vein):
    m, nt, b = mat(name, .16, 0, base, .6)
    n = node(nt, "ShaderNodeTexNoise", Scale=6, Detail=14, Roughness=.6, Distortion=3.2)
    w = nt.nodes.new("ShaderNodeTexWave")
    w.inputs["Scale"].default_value, w.inputs["Distortion"].default_value = 2.2, 12
    nt.links.new(n.outputs["Color"], w.inputs["Vector"])
    nt.links.new(ramp(nt, w.outputs["Fac"], [(.0, vein), (.12, base)]), b.inputs["Base Color"])
    return m


DESK = wood("desk", (.06, .028, .012), (.24, .12, .055)) if NIGHT else wood("desk", (.36, .21, .1), (.68, .47, .27))
WALL = plaster("wall", (.06, .06, .075) if NIGHT else (.8, .78, .74))
# the lamp in the Frenz blue, a deep glossy enamel (#2b3fb8-ish), black only for the small parts
LAMP_BLACK = mat("lamp-blue", .28, 0, (.02, .045, .42) if not NIGHT else (.03, .07, .6), 1)[0]
LAMP_DARK = mat("lamp-dark", .4, 0, (.012, .012, .016), .3)[0]
ENAMEL = mat("enamel", .25, 0, (.86, .85, .82), .5)[0]
CABLE = mat("cable", .55, 0, (.02, .02, .025))[0]
BRASS = mat("brass", .2, 1, (.8, .56, .26))[0]
STEEL = mat("steel", .28, .95, (.55, .55, .57))[0]
STONE = marble("stone", (.035, .035, .04), (.32, .3, .3))
FRAME = mat("window-frame", .5, .2, (.02, .02, .022))[0]
GLASS = mat("glass", .01, 0, (1, 1, 1), trans=1)[0]
PAPER = mat("paper", .85, 0, (.85, .83, .78))[0]
CERAMIC = mat("ceramic", .22, 0, (.85, .84, .8), .6)[0]
LEAF = mat("leaf", .4, 0, (.05, .15, .05), .2)[0]


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def box(size, loc, m, bevel=.003, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments = bevel, 3
    return o


def cyl(r, depth, loc, m, rot=(0, 0, 0), verts=96, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = smooth(bpy.context.object)
    o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments, bv.limit_method = bevel, 3, "ANGLE"
    return o


def rod(p0, p1, r, m):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r, depth=d.length, location=(p0 + p1) / 2)
    o = smooth(bpy.context.object)
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    o.data.materials.append(m)
    return o


def ball(r, loc, m):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=r, location=loc)
    o = smooth(bpy.context.object)
    o.data.materials.append(m)
    return o


# ---- The room: desk surface z = 0, the wall and its window behind (y = WALL_Y) ----------
WALL_Y = .62
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
desk = bpy.context.object
desk.scale = (3, 2.4, 1)
desk.location = (0, -.6, 0)
desk.data.materials.append(DESK)
box((3, .05, .05), (0, WALL_Y - .2, -.025), DESK, .01)  # the desk's back edge, against the wall
# the wall with a tall window opening (x from -.55 to .55, z from .18 to 2)
WX, WZ0, WZ1 = .55, .18, 2.0
for loc, size in (((0, WALL_Y, -1), (6, .06, 2)), ((0, WALL_Y, WZ1 + 1.5), (6, .06, 3)), ((-WX - 1.5, WALL_Y, 1), (3, .06, 4)), ((WX + 1.5, WALL_Y, 1), (3, .06, 4))):
    box(size, loc, WALL, 0)
# steel window frame: outer frame, mullions and a transom, the sill
for x in (-WX, -WX / 3, WX / 3, WX):
    box((.022, .05, WZ1 - WZ0), (x, WALL_Y, (WZ0 + WZ1) / 2), FRAME, .002)
for z in (WZ0, .95, WZ1):
    box((2 * WX + .022, .05, .022), (0, WALL_Y, z), FRAME, .002)
box((2 * WX + .12, .16, .025), (0, WALL_Y - .06, WZ0 - .012), WALL, .004)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, WALL_Y + .01, (WZ0 + WZ1) / 2), rotation=(rad(90), 0, 0))
pane = bpy.context.object
pane.scale = (2 * WX, WZ1 - WZ0, 1)
pane.data.materials.append(GLASS)
# outside: the sky, and a city far away whose lights blur into soft discs
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 160, 20), rotation=(rad(90), 0, 0))
sky = bpy.context.object
sky.scale = (500, 260, 1)
sm, snt, sb = mat("sky", 1)
tc = snt.nodes.new("ShaderNodeTexCoord")
sep = snt.nodes.new("ShaderNodeSeparateXYZ")
snt.links.new(tc.outputs["Generated"], sep.inputs[0])
stops = [(.0, (1, .42, .16)), (.18, (.4, .16, .3)), (.45, (.06, .05, .16)), (1, (.01, .015, .05))] if NIGHT else [(.0, (.98, .9, .8)), (.25, (.62, .78, .98)), (1, (.3, .52, .92))]
sky_col = ramp(snt, sep.outputs[1], stops)
em = snt.nodes.new("ShaderNodeEmission")
em.inputs["Strength"].default_value = 1.1 if NIGHT else 1.25
snt.links.new(sky_col, em.inputs["Color"])
snt.links.new(em.outputs[0], snt.nodes["Material Output"].inputs["Surface"])
sky.data.materials.append(sm)
if not NIGHT:  # soft clouds drifting across the blue (no box city — 2026-12-13: "more realistic")
    cl = snt.nodes.new("ShaderNodeTexNoise")
    cl.inputs["Scale"].default_value, cl.inputs["Detail"].default_value, cl.inputs["Roughness"].default_value = 3.5, 10, .6
    snt.links.new(tc.outputs["Generated"], cl.inputs["Vector"])
    cm = ramp(snt, cl.outputs[0], [(.52, (0, 0, 0)), (.72, (1, 1, 1))])
    mx = snt.nodes.new("ShaderNodeMix")
    mx.data_type = "RGBA"
    snt.links.new(cm, mx.inputs["Factor"])
    snt.links.new(sky_col, mx.inputs[6])  # the colour A / B sockets (a Mix node names several sockets "A")
    mx.inputs[7].default_value = (1, .99, .97, 1)
    snt.links.new(mx.outputs[2], em.inputs["Color"])
lights = mat("window-lights", .5, 0, (1, .75, .45), 0, 25 if NIGHT else 0, (1, .75, .45))[0]
if NIGHT:
    for i in range(160):
        ball(.25, (rnd.uniform(-100, 100), rnd.uniform(85, 135), rnd.uniform(-6, 6)), lights)

# ---- The lamp: an articulated office lamp, its head over the plinth ----------------------
BASE = Vector((-.34, .16, 0))
cyl(.085, .018, BASE + Vector((0, 0, .011)), LAMP_BLACK, verts=128, bevel=.005)
cyl(.088, .004, BASE + Vector((0, 0, .002)), LAMP_DARK, verts=128, bevel=.0015)  # the rubber foot ring
cyl(.02, .02, BASE + Vector((0, 0, .03)), BRASS, bevel=.002)
cyl(.007, .012, BASE + Vector((.05, -.04, .024)), BRASS, verts=32, bevel=.001)  # the switch
# the cable: from the back of the base, a lazy curve off the desk
cpts = [BASE + Vector((0, .07, .004)), BASE + Vector((.04, .2, .004)), BASE + Vector((-.06, .34, .004)), BASE + Vector((-.25, .42, .004))]
cc = bpy.data.curves.new("cable", "CURVE")
cc.dimensions, cc.bevel_depth, cc.bevel_resolution = "3D", .0035, 4
sp = cc.splines.new("NURBS")
sp.points.add(len(cpts) - 1)
for i, q in enumerate(cpts):
    sp.points[i].co = (*q, 1)
sp.use_endpoint_u, sp.order_u = True, 3
co = bpy.data.objects.new("cable", cc)
co.data.materials.append(CABLE)
scene.collection.objects.link(co)
J1 = BASE + Vector((0, 0, .04))
J2 = Vector((-.25, .1, .42))
J3 = Vector((-.02, .03, .44))
for o in (-.009, .009):  # paired arm rods, as on a real architect lamp
    rod(J1 + Vector((o, 0, 0)), J2 + Vector((o, 0, 0)), .0055, LAMP_BLACK)
    rod(J2 + Vector((o, 0, 0)), J3 + Vector((o, 0, 0)), .0055, LAMP_BLACK)
rod(J1 + Vector((.03, 0, .05)), J2 + Vector((.02, -.02, -.12)), .0012, STEEL)  # the spring
for j in (J1, J2, J3):
    cyl(.014, .03, j, BRASS, (0, rad(90), 0), 48, .002)
    for side in (-.019, .019):  # the tension knobs either side of each joint
        cyl(.009, .008, j + Vector((side, 0, 0)), BRASS, (0, rad(90), 0), 32, .0015)
# the head: a cone shade pointing down and slightly forward at the plinth
HEAD = J3 + Vector((.02, -.01, -.02))
bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=.085, radius2=.03, depth=.13, location=HEAD - Vector((0, 0, .05)), end_fill_type="NOTHING")
shade = smooth(bpy.context.object)
shade.rotation_euler = (rad(-12), 0, 0)
shade.data.materials.append(LAMP_BLACK)
sol = shade.modifiers.new("s", "SOLIDIFY")
sol.thickness = .0025
shade.data.materials.append(ENAMEL)  # white enamel inside, as on a real task lamp
sol.material_offset = 1
bv = shade.modifiers.new("b", "BEVEL")
bv.width, bv.segments = .001, 2
# the rolled rim of the shade and the brass collar where it meets the arm
bpy.ops.mesh.primitive_torus_add(major_radius=.085, minor_radius=.0035, major_segments=128, minor_segments=16)
rim = smooth(bpy.context.object)
rim.data.materials.append(LAMP_BLACK)
rim.parent = shade
rim.location = (0, 0, -.065)
cyl(.032, .02, (0, 0, 0), BRASS, verts=64, bevel=.002).parent = shade
bpy.context.object.location = (0, 0, .07)
bulb = mat("bulb", .3, 0, (1, .92, .76), 0, 60, (1, .8, .56))[0]
ball(.028, HEAD - Vector((0, .01, .1)), bulb)
spot = bpy.data.lights.new("lamp", "SPOT")
spot.energy, spot.color, spot.spot_size, spot.spot_blend, spot.shadow_soft_size = (60 if NIGHT else 38), (1, .74, .45), rad(70), .55, .03
so = bpy.data.objects.new("lamp", spot)
so.location = HEAD - Vector((0, .01, .1))
so.rotation_euler = (Vector((0, -.02, 0)) - so.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(so)

# ---- The plinth and the logo ------------------------------------------------------------
cyl(.075, .022, (0, 0, .011), STONE, verts=128, bevel=.004)
LOGO_H = .2
# the logo's outline box inside public/brand/frenz-logo.png (px: x0, x1, y0 top, y1 bottom), measured from its alpha
LOGO_BOX_PX = (145, 421, 85, 446)
PX0, PX1, PY0, PY1 = LOGO_BOX_PX


def logo():
    """The Frenz F: the traced outline of public/brand/frenz-logo.png, extruded and bevelled, the logo on its face."""
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=LOGO_SVG)
    curves = [o for o in bpy.data.objects if o not in before and o.type == "CURVE"]
    # a solid acrylic thickness: about a tenth of its height, with a rounded edge that catches the lamp
    hgt = max(c.dimensions.y for c in curves) or 1
    for c in curves:
        c.data.dimensions = "2D"
        c.data.fill_mode = "BOTH"
        c.data.extrude = hgt * .05
        c.data.bevel_depth = hgt * .012
        c.data.bevel_resolution = 5
    bpy.ops.object.select_all(action="DESELECT")
    for c in curves:
        c.select_set(True)
    bpy.context.view_layer.objects.active = curves[0]
    bpy.ops.object.convert(target="MESH")
    if len(curves) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    s = LOGO_H / o.dimensions.y
    o.scale = (s, s, s)
    o.rotation_euler = (rad(90), 0, 0)  # stand it up, its face toward the camera (-y)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    smooth(o)
    # the logo's own colours: the picture projected front to back, so the sides carry the colour of the face's edge
    me = o.data
    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    # the traced outline sits inside the 512 px picture; its box there, so the colours land where they belong
    uvl = me.uv_layers.new(name="logo")
    for loop in me.loops:
        v = me.vertices[loop.vertex_index].co
        u = (PX0 + (v.x - x0) / (x1 - x0) * (PX1 - PX0)) / 512
        w = 1 - (PY1 - (v.z - z0) / (z1 - z0) * (PY1 - PY0)) / 512
        uvl.data[loop.index].uv = (u, w)
    m, nt, b = mat("logo", .18, 0, (1, 1, 1), 1)
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(LOGO_PNG)
    img.extension = "EXTEND"
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "logo"
    nt.links.new(uvn.outputs[0], img.inputs[0])
    # richer colour (2026-12-13): a touch more saturation, a glossy acrylic coat, only a whisper of glow
    hs = nt.nodes.new("ShaderNodeHueSaturation")
    hs.inputs["Saturation"].default_value, hs.inputs["Value"].default_value = 1.22, 1.02
    nt.links.new(img.outputs["Color"], hs.inputs["Color"])
    nt.links.new(hs.outputs[0], b.inputs["Base Color"])
    nt.links.new(hs.outputs[0], b.inputs["Emission Color"])
    b.inputs["Roughness"].default_value = .12
    b.inputs["Emission Strength"].default_value = .1 if NIGHT else .04
    b.inputs["Coat Roughness"].default_value = .04
    o.data.materials.clear()
    o.data.materials.append(m)
    pivot = bpy.data.objects.new("logo-pivot", None)
    scene.collection.objects.link(pivot)
    # it HOVERS a little above the plinth and turns around its own middle (owner 2026-12-12: "it's not in the
    # middle", then "the logo doesn't position in the middle of the lamp bulb"): the F, the plinth and the bulb share
    # one centre line at every angle, and no foot swings off the stone
    # standing still it STANDS on the stone (2026-12-13) — a still logo hovering would look like a mistake
    pivot.location = (0, 0, .022 + LOGO_H / 2 + .001)
    o.parent = pivot
    o.location = (0, 0, 0)
    return pivot, o


pivot, logo_obj = logo()
# STANDSTILL (owner, 2026-12-13): turned a little toward the lamp so its depth and bevel catch the light
pivot.rotation_euler = (0, 0, rad(-24))

# ---- A few honest desk things: a closed notebook and pen, a mug ----------------------------
box((.16, .22, .014), (.3, -.12, .007), mat("cover", .55, 0, (.03, .05, .2) if not NIGHT else (.04, .03, .03))[0], .004, (0, 0, rad(-12)))
box((.155, .215, .01), (.3, -.12, .012), PAPER, .002, (0, 0, rad(-12)))
rod((.22, -.05, .023), (.36, -.2, .023), .004, BRASS)
cyl(.04, .09, (.36, .2, .045), CERAMIC, verts=64, bevel=.004)
cyl(.036, .002, (.36, .2, .088), mat("coffee", .1, 0, (.04, .02, .01))[0], verts=48)


# ---- Light ------------------------------------------------------------------------------
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (.15, .17, .3, 1) if NIGHT else (.8, .85, .95, 1)
bg.inputs[1].default_value = .06 if NIGHT else .35
# daylight through the window (soft, from the sky), a dusk glow at night
win = bpy.data.lights.new("window", "AREA")
win.shape, win.size, win.size_y = "RECTANGLE", 2 * WX, WZ1 - WZ0
win.energy = 18 if NIGHT else 140
win.color = (1, .55, .35) if NIGHT else (.92, .95, 1)
wo = bpy.data.objects.new("window", win)
wo.location = (0, WALL_Y - .04, (WZ0 + WZ1) / 2)
wo.rotation_euler = (rad(-90), 0, 0)
scene.collection.objects.link(wo)
fill = bpy.data.lights.new("fill", "AREA")
fill.size, fill.energy, fill.color = 2, (3 if NIGHT else 30), (.6, .7, 1) if NIGHT else (1, .97, .93)
fo = bpy.data.objects.new("fill", fill)
fo.location = (0, -2.2, 1.2)
fo.rotation_euler = (Vector((0, 0, 0)) - fo.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(fo)

# ---- Camera: a seated eye a little above the desk -----------------------------------------
c = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", c)
scene.collection.objects.link(cam)
scene.camera = cam
c.sensor_fit = "VERTICAL"
c.sensor_height = 24
c.lens = 13.5
cam.location = (0, -.98, .24)
cam.rotation_euler = (Vector((0, .3, -.32)) - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
c.dof.use_dof = True
c.dof.focus_object = pivot
c.dof.aperture_fstop = .9
r = scene.render
r.resolution_x, r.resolution_y = 1080, 2400
r.resolution_percentage = int(100 * SCALE)
r.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 10
scene.cycles.glossy_bounces = 6
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .015
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = .2 if NIGHT else .15
r.image_settings.file_format = "PNG"

# where the logo sits in the picture: the square the turning loop covers (a little larger than the logo and its pool)
# every angle of the turn: the box must hold the F wherever it swings
pts = [Vector((x, y, .0)) for x in (-.08, .08) for y in (-.08, .08)]
for ang in range(0, 360, 15):
    pivot.rotation_euler = (0, 0, rad(ang))
    bpy.context.view_layer.update()
    pts += [logo_obj.matrix_world @ Vector(v) for v in logo_obj.bound_box]
pivot.rotation_euler = (0, 0, rad(-24))
bpy.context.view_layer.update()
uv = [world_to_camera_view(scene, cam, p) for p in pts]
u0, u1 = min(p.x for p in uv), max(p.x for p in uv)
v0, v1 = min(p.y for p in uv), max(p.y for p in uv)
cx, cy = (u0 + u1) / 2, (v0 + v1) / 2
half_w = max(u1 - u0, (v1 - v0) * 2400 / 1080) / 2 * 1.12
half_h = half_w * 1080 / 2400
BOX = (cx - half_w, cx + half_w, cy - half_h, cy + half_h)  # x0, x1, y0, y1 in 0..1, y up
print("LOGO_BOX", " ".join(f"{v:.5f}" for v in BOX))

if MODE == "probe":
    raise SystemExit(0)
if MODE == "plate":
    # the room WITHOUT the logo (owner 2026-12-12: "edges that feel the logo is double"): the logo lives only in the
    # square the page lays over it (its first frame, then the turning loop), so a still logo can never peek out
    for o in [logo_obj, *logo_obj.children]:
        o.hide_render = True
    r.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print("RENDERED", OUT)
if MODE == "scene":
    r.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print("RENDERED", OUT)
elif MODE == "spin":
    # one full slow turn, only the logo's square rendered each frame (render border, cropped)
    r.use_border, r.use_crop_to_border = True, True
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = BOX
    # every frame set by hand: an even turn with no easing, so frame FRAMES + 1 would be frame 1 again (a seamless loop)
    import os
    os.makedirs(OUT, exist_ok=True)
    for f in range(FRAMES):
        r.filepath = os.path.join(OUT, f"f-{f + 1:04d}.png")
        if os.path.exists(r.filepath):  # resumable: a stopped run picks up where it left off
            continue
        pivot.rotation_euler = (0, 0, rad(360 * f / FRAMES))
        bpy.ops.render.render(write_still=True)
    print("RENDERED", OUT)
