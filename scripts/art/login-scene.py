# The sign-in page's scene (owner, 2026-12-12): "a realistic office lamp on a table with a window at the background …
# one Frenzsave logo in 3D that rotates slowly … medias icons and chatting [bubbles] coming in to the lamp table —
# downloading, chatting and creating".
#
# A writing desk under an articulated office lamp, a tall window behind it, the Frenz F — extruded from the real logo,
# its colours on its face — standing on a small stone plinth in the lamp's pool of light. Seen from a seated eye a
# little above the desk: window and lamp in the top third, the desk below, its near edge soft (depth of field) so the
# page's buttons read over it. day = the light theme (soft daylight, white oak); night = the dark theme (dusk outside,
# walnut, the lamp the main light).
#
#   blender -b --factory-startup -P scripts/art/login-scene.py -- scene <out.png> <day|night> [scale] [samples]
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


def wood(name, dark, light, rough=.3, along=(1, 22, 1)):
    m, nt, b = mat(name, rough, 0, dark, .35)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = along
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = node(nt, "ShaderNodeTexNoise", Scale=2.4, Detail=12, Roughness=.62, Distortion=1.6)
    nt.links.new(mp.outputs[0], n.inputs["Vector"])
    mid = tuple((x + y) / 2 for x, y in zip(dark, light))
    nt.links.new(ramp(nt, n.outputs[0], [(.3, dark), (.7, light), (.5, mid)]), b.inputs["Base Color"])
    bp = node(nt, "ShaderNodeBump", Strength=.08, Distance=.0005)
    nt.links.new(n.outputs[0], bp.inputs["Height"])
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return m


DESK = wood("desk", (.05, .025, .012), (.2, .11, .055)) if NIGHT else wood("desk", (.5, .36, .22), (.78, .62, .44))
WALL = mat("wall", .9, 0, (.05, .05, .06) if NIGHT else (.78, .76, .72))[0]
LAMP_BLACK = mat("lamp-black", .38, 0, (.012, .012, .014), .3)[0]
BRASS = mat("brass", .22, 1, (.75, .52, .24))[0]
STEEL = mat("steel", .3, .9, (.5, .5, .52))[0]
STONE = mat("stone", .35, 0, (.02, .02, .022), .5)[0]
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
em.inputs["Strength"].default_value = 1.1 if NIGHT else 2.2
snt.links.new(sky_col, em.inputs["Color"])
snt.links.new(em.outputs[0], snt.nodes["Material Output"].inputs["Surface"])
sky.data.materials.append(sm)
city = mat("city", .5, 0, (.02, .02, .02))[0]
for i in range(70):  # tower blocks far off in silhouette, and lit windows
    x = rnd.uniform(-30, 30)
    h = rnd.uniform(1, 6)
    box((rnd.uniform(4, 10), 4, h * 2.2), (x * 4, rnd.uniform(110, 150), h * 1.1 - 9), city, 0)
lights = mat("window-lights", .5, 0, (1, .75, .45), 0, 25 if NIGHT else 0, (1, .75, .45))[0]
if NIGHT:
    for i in range(160):
        ball(.25, (rnd.uniform(-100, 100), rnd.uniform(85, 135), rnd.uniform(-6, 10)), lights)

# ---- The lamp: an articulated office lamp, its head over the plinth ----------------------
BASE = Vector((-.34, .16, 0))
cyl(.085, .018, BASE + Vector((0, 0, .009)), LAMP_BLACK, verts=96, bevel=.004)
cyl(.02, .02, BASE + Vector((0, 0, .028)), BRASS, bevel=.002)
J1 = BASE + Vector((0, 0, .04))
J2 = Vector((-.25, .1, .42))
J3 = Vector((-.02, .03, .44))
for o in (-.009, .009):  # paired arm rods, as on a real architect lamp
    rod(J1 + Vector((o, 0, 0)), J2 + Vector((o, 0, 0)), .0055, LAMP_BLACK)
    rod(J2 + Vector((o, 0, 0)), J3 + Vector((o, 0, 0)), .0055, LAMP_BLACK)
rod(J1 + Vector((.03, 0, .05)), J2 + Vector((.02, -.02, -.12)), .0012, STEEL)  # the spring
for j in (J1, J2, J3):
    cyl(.014, .03, j, BRASS, (0, rad(90), 0), 48, .002)
# the head: a cone shade pointing down and slightly forward at the plinth
HEAD = J3 + Vector((.02, -.01, -.02))
bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=.085, radius2=.03, depth=.13, location=HEAD - Vector((0, 0, .05)), end_fill_type="NOTHING")
shade = smooth(bpy.context.object)
shade.rotation_euler = (rad(-12), 0, 0)
shade.data.materials.append(LAMP_BLACK)
sol = shade.modifiers.new("s", "SOLIDIFY")
sol.thickness = .002
inner = mat("shade-inner", .3, 1, (.85, .7, .45))[0]
shade.data.materials.append(inner)
sol.material_offset = 1
bulb = mat("bulb", .3, 0, (1, .9, .7), 0, 40, (1, .78, .5))[0]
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
    nt.links.new(img.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(img.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = .25 if NIGHT else .12
    b.inputs["Coat Roughness"].default_value = .04
    o.data.materials.clear()
    o.data.materials.append(m)
    pivot = bpy.data.objects.new("logo-pivot", None)
    scene.collection.objects.link(pivot)
    # it HOVERS a little above the plinth and turns around its own middle (owner 2026-12-12: "it's not in the
    # middle", then "the logo doesn't position in the middle of the lamp bulb"): the F, the plinth and the bulb share
    # one centre line at every angle, and no foot swings off the stone
    pivot.location = (0, 0, .022 + LOGO_H / 2 + .022)
    o.parent = pivot
    o.location = (0, 0, 0)
    return pivot, o


pivot, logo_obj = logo()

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
scene.cycles.max_bounces = 5
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast" if NIGHT else "AgX - Base Contrast"
scene.view_settings.exposure = .1 if NIGHT else .35
r.image_settings.file_format = "PNG"

# where the logo sits in the picture: the square the turning loop covers (a little larger than the logo and its pool)
# every angle of the turn: the box must hold the F wherever it swings
pts = [Vector((x, y, .0)) for x in (-.08, .08) for y in (-.08, .08)]
for ang in range(0, 360, 15):
    pivot.rotation_euler = (0, 0, rad(ang))
    bpy.context.view_layer.update()
    pts += [logo_obj.matrix_world @ Vector(v) for v in logo_obj.bound_box]
pivot.rotation_euler = (0, 0, 0)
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
