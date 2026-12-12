# The "Create your profile" page's background (owner, 2026-12-12; the lamp the same day): "a realistic notebook … the page feels like a note
# with a sunset reflection at the top, like a realistic notebook under a window in sunset, both in light and dark mode".
#
# Seen from straight above: a spiral notebook open on a walnut desk. Low sunset light comes through a window beyond its
# top edge — warm panes of light, the window bars' soft shadows and a few leaves fall across the top of the page and
# flare on the spiral's metal; the rest of the page lies in calm, even shade where the form sits.
#   day   = the light theme: ivory paper with faint blue rules, a golden-orange sunset
#   night = the dark theme: a black-paper notebook at dusk, the last magenta-orange light, a deep blue room
#
#   blender -b --factory-startup -P scripts/art/welcome-notebook.py -- <out.png> <day|night> <tall|wide> [scale] [samples]
#   then: node scripts/art/welcome-notebook-encode.mjs <folder>
import bpy, math, random, sys
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
OUT, MOOD, CAM = a[:3]
SCALE = float(a[3]) if len(a) > 3 else 1
SAMPLES = int(a[4]) if len(a) > 4 else 96
NIGHT = MOOD == "night"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = random.Random(5)
rad = math.radians

W, H = .24, (.6 if CAM == "tall" else .42)  # the page, metres (x across, y up the page)
TOP = H / 2              # y of the page's top edge, where the spiral is


def mat(name, rough=.5, metal=0, colour=(.5, .5, .5), coat=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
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


def mix(nt, fac, a_, b_):
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    nt.links.new(fac, m.inputs[0]) if not isinstance(fac, float) else None
    if isinstance(fac, float):
        m.inputs[0].default_value = fac
    for i, v in ((6, a_), (7, b_)):
        if isinstance(v, tuple):
            m.inputs[i].default_value = (*v, 1)
        else:
            nt.links.new(v, m.inputs[i])
    return m.outputs[2]


def paper():
    """Paper: soft fibres and a faint mottling, ruled lines every 8 mm, a margin line, punched holes under the spiral."""
    base = (.020, .020, .023) if NIGHT else (.86, .84, .79)
    rule = (.07, .07, .085) if NIGHT else (.42, .55, .80)
    margin = (.20, .05, .07) if NIGHT else (.85, .38, .36)
    m, nt, b = mat("paper", .92 if not NIGHT else .7, 0, base)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]
    fib = node(nt, "ShaderNodeTexNoise", Scale=900, Detail=6, Roughness=.7)
    nt.links.new(obj, fib.inputs["Vector"])
    mot = node(nt, "ShaderNodeTexNoise", Scale=14, Detail=4, Roughness=.6)
    nt.links.new(obj, mot.inputs["Vector"])
    col = mix(nt, mot.outputs[0], tuple(c * .97 for c in base), tuple(min(1, c * 1.03) for c in base))
    # ruled lines along x, every 8 mm, from 4 cm under the top to the foot
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(obj, sep.inputs[0])
    ymod = node(nt, "ShaderNodeMath")
    ymod.operation = "PINGPONG"
    nt.links.new(sep.outputs[1], ymod.inputs[0])
    ymod.inputs[1].default_value = .004
    line = node(nt, "ShaderNodeMath")
    line.operation = "LESS_THAN"
    nt.links.new(ymod.outputs[0], line.inputs[0])
    line.inputs[1].default_value = .00022
    below = node(nt, "ShaderNodeMath")
    below.operation = "LESS_THAN"
    nt.links.new(sep.outputs[1], below.inputs[0])
    below.inputs[1].default_value = TOP - .045
    lines = node(nt, "ShaderNodeMath")
    lines.operation = "MULTIPLY"
    nt.links.new(line.outputs[0], lines.inputs[0])
    nt.links.new(below.outputs[0], lines.inputs[1])
    fade = node(nt, "ShaderNodeMath")
    fade.operation = "MULTIPLY"
    nt.links.new(lines.outputs[0], fade.inputs[0])
    fade.inputs[1].default_value = .55
    col = mix(nt, fade.outputs[0], col, rule)
    # the margin, 2.2 cm from the left edge
    mg = node(nt, "ShaderNodeMath")
    mg.operation = "COMPARE"
    nt.links.new(sep.outputs[0], mg.inputs[0])
    mg.inputs[1].default_value = -W / 2 + .022
    mg.inputs[2].default_value = .00028
    mgf = node(nt, "ShaderNodeMath")
    mgf.operation = "MULTIPLY"
    nt.links.new(mg.outputs[0], mgf.inputs[0])
    mgf.inputs[1].default_value = .6
    col = mix(nt, mgf.outputs[0], col, margin)
    nt.links.new(col, b.inputs["Base Color"])
    bmp = node(nt, "ShaderNodeBump", Strength=.08, Distance=.0004)
    nt.links.new(fib.outputs[0], bmp.inputs["Height"])
    nt.links.new(bmp.outputs[0], b.inputs["Normal"])
    b.inputs["Subsurface Weight"].default_value = .0 if NIGHT else .08
    b.inputs["Sheen Weight"].default_value = .25
    return m


def walnut():
    m, nt, b = mat("walnut", .34, 0, (.1, .05, .025), .35)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (40, 2.2, 40)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = node(nt, "ShaderNodeTexNoise", Scale=3, Detail=10, Roughness=.62, Distortion=1.4)
    nt.links.new(mp.outputs[0], n.inputs["Vector"])
    nt.links.new(ramp(nt, n.outputs[0], [(.3, (.035, .016, .008)), (.7, (.16, .085, .04)), (.5, (.09, .045, .02))]), b.inputs["Base Color"])
    bmp = node(nt, "ShaderNodeBump", Strength=.15, Distance=.0006)
    nt.links.new(n.outputs[0], bmp.inputs["Height"])
    nt.links.new(bmp.outputs[0], b.inputs["Normal"])
    return m


PAPER = paper()
EDGE = mat("page-edges", .9, 0, (.035, .035, .04) if NIGHT else (.78, .76, .71))[0]
COVER = mat("cover", .55, 0, (.015, .016, .02) if NIGHT else (.06, .1, .35), .2)[0]  # Frenz-blue board, black at night
WIRE = mat("wire", .1, 1, (.78, .78, .8) if not NIGHT else (.6, .6, .65))[0]
HOLE = mat("hole", 1, 0, (.004, .004, .004))[0]
DESK = walnut()
GRAPHITE = mat("graphite", .4, .3, (.05, .05, .055))[0]
PENCIL = mat("pencil", .35, 0, (.047, .102, .991) if not NIGHT else (.198, .050, .776), .4)[0]
CEDAR = mat("cedar", .7, 0, (.6, .42, .26))[0]
SHADE = mat("shade", 1, 0, (.2, .2, .2))[0]


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def box(size, loc, m, bevel=0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(m)
    if bevel:
        bv = o.modifiers.new("b", "BEVEL")
        bv.width, bv.segments = bevel, 3
    return o


def unseen(o):
    o.visible_camera = False
    o.visible_glossy = False
    return o


# ---- The desk and the notebook ---------------------------------------------------
bpy.ops.mesh.primitive_plane_add(size=4, location=(0, 0, -.012))
bpy.context.object.data.materials.append(DESK)
box((W + .009, H + .006, .003), (0, -.003, -.0095), COVER, .001)      # the back board, a little larger
box((W - .001, H - .004, .0075), (.0015, -.002, -.0045), EDGE, .0006)    # the stack of pages under the top one

# the top page: finely divided so it can lift gently near the spiral and wave a little, as paper does
bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=220, size=1, location=(0, 0, 0))
page = bpy.context.object
page.scale = (W, H, 1)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
for v in page.data.vertices:
    x, y = v.co.x, v.co.y
    lift = max(0, (y - (TOP - .03)) / .03) ** 2 * .0035          # rising into the coil
    wave = math.sin(x * 38 + y * 9) * .00025 + math.sin(y * 21) * .0002
    v.co.z = lift + wave
smooth(page)
page.data.materials.append(PAPER)
sol = page.modifiers.new("s", "SOLIDIFY")
sol.thickness = .0002

# punched holes and the wire coil along the top
n_coils = 30
pitch = (W - .02) / (n_coils - 1)
for i in range(n_coils):
    x = -W / 2 + .01 + i * pitch
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.0021, depth=.0004, location=(x, TOP - .008, .0006))
    bpy.context.object.data.materials.append(HOLE)
    bpy.ops.mesh.primitive_torus_add(major_radius=.0058, minor_radius=.00065, major_segments=48, minor_segments=12, location=(x + .0006, TOP - .0035, .0028), rotation=(0, rad(90), rad(-8)))
    smooth(bpy.context.object).data.materials.append(WIRE)

# a pencil beside the page (in the wide picture) and a sharpened tip
px, py = W / 2 + .07, -.02
bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=.0042, depth=.16, location=(px, py, -.0075), rotation=(rad(90), 0, rad(-14)))
bpy.context.object.data.materials.append(PENCIL)
tipdir = Vector((math.sin(rad(14)), math.cos(rad(14)) * -1, 0))
bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=.0042, radius2=.0008, depth=.02, location=(px - tipdir.x * -.09, py + tipdir.y * -.09 * -1 - .0, -.0075))
cone = bpy.context.object
cone.rotation_euler = (rad(90), 0, rad(-14 + 180))
cone.location = (px + math.sin(rad(14)) * -.09 * -1 * 0 + .09 * math.sin(rad(-14)) * -1 * 0 + .022 * 0 + -.0, py - .09, -.0075)
cone.data.materials.append(CEDAR)
cone.location = Vector((px, py, -.0075)) + Vector((math.sin(rad(14)), -math.cos(rad(14)), 0)) * .09

# ---- Light: a sunset through a window beyond the top of the page ------------------
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
ELEV = rad(13)
sun = bpy.data.lights.new("sun", "SUN")
sun.angle = rad(1.6)
if NIGHT:
    sun.energy, sun.color = 7, (1, .28, .24)
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.08, .11, .32, 1), .12
else:
    sun.energy, sun.color = 12, (1, .47, .2)
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.62, .70, .92, 1), .32
so = bpy.data.objects.new("sun", sun)
d = Vector((0, -math.cos(ELEV), -math.sin(ELEV))).normalized()
so.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(so)

# the window wall beyond the top: only a band of light reaches the top of the page, through four panes
WY = TOP + .16
t = math.tan(ELEV)
lit_far, lit_near = TOP + .07, TOP - .17          # where the light starts and stops on the desk/page (y)
z_sill, z_head = (WY - lit_far) * t, (WY - lit_near) * t
unseen(box((3, .01, z_sill + 1), (0, WY, z_sill - (z_sill + 1) / 2), SHADE))
unseen(box((3, .01, 1), (0, WY, z_head + .5), SHADE))
for x in (-.62, .62):                               # the window's sides: light only across the page's width and a bit
    unseen(box((1, .01, z_head - z_sill + .02), (x + (.5 if x > 0 else -.5), WY, (z_sill + z_head) / 2), SHADE))
for x in (-.075, .045):                             # mullions
    unseen(box((.006, .012, z_head - z_sill), (x, WY, (z_sill + z_head) / 2), SHADE))
unseen(box((1.2, .012, .0016), (0, WY, z_sill + (z_head - z_sill) * .52), SHADE))  # transom
for i in range(34):                                 # leaves of a plant on the sill: soft leaf shadows on the page's right
    lx = rnd.uniform(.03, .16)
    lz = z_sill + (z_head - z_sill) * rnd.uniform(.05, .75) * rnd.uniform(.3, 1)
    unseen(box((rnd.uniform(.012, .026), .002, rnd.uniform(.004, .008)), (lx, WY - .02 - rnd.uniform(0, .02), lz), SHADE, 0, (rad(rnd.uniform(-20, 20)), 0, rad(rnd.uniform(-70, 70)))))

# soft room light from above, cool, so the shaded page is calm and even
area = bpy.data.lights.new("room", "AREA")
area.size = 1.6
area.energy = .5 if NIGHT else 6
area.color = (.45, .55, 1) if NIGHT else (.85, .9, 1)
ao = bpy.data.objects.new("room", area)
ao.location = (0, -.3, 1.6)
ao.rotation_euler = (Vector((0, 0, 0)) - ao.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(ao)
# the sunset's warm bounce off the sill
bounce = bpy.data.lights.new("bounce", "AREA")
bounce.size, bounce.energy, bounce.color = .5, (.5 if NIGHT else 2), (1, .55, .35)
bo = bpy.data.objects.new("bounce", bounce)
bo.location = (0, WY - .05, .25)
bo.rotation_euler = (Vector((0, 0, 0)) - bo.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(bo)

# ---- The lamp (owner, 2026-12-12: "a realistic lamp at the top of the page … like it's on the roof … the lamp that's
# lighting up the page"). A pendant hangs above the top of the page: its warm bulb inside a deep shade throws a pool of
# light over the page that softens away toward the foot. The shade itself is out of this top-down picture's view —
# the page draws the lamp, rendered on its own by scripts/art/welcome-lamp.py, at the top of the screen.
LX, LY, LZ = 0, TOP - .1, .56
bulb = bpy.data.lights.new("bulb", "POINT")
bulb.energy = 26 if NIGHT else 30
bulb.color = (1, .7, .42)
bulb.shadow_soft_size = .02
bob = bpy.data.objects.new("bulb", bulb)
bob.location = (LX, LY, LZ)
scene.collection.objects.link(bob)
bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=.072, radius2=.03, depth=.2, location=(LX, LY, LZ - .06), end_fill_type="NOTHING")
shade = unseen(bpy.context.object)
shade.data.materials.append(SHADE)
shade.modifiers.new("s", "SOLIDIFY").thickness = .002
bpy.ops.mesh.primitive_circle_add(vertices=64, radius=.03, fill_type="NGON", location=(LX, LY, LZ + .04))
unseen(bpy.context.object).data.materials.append(SHADE)

# ---- Camera ---------------------------------------------------------------------
c = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", c)
scene.collection.objects.link(cam)
scene.camera = cam
r = scene.render
if CAM == "tall":
    # phones: the page fills the screen, the spiral at the very top
    # phones (owner, 2026-12-12, marked on the picture): the WHOLE page — the spiral and a strip of sunlit desk above
    # it, both side edges with the page stack and the cover showing — so it reads as a real notebook, not a crop
    # 1080 x 2400 (9:20): the full width on any phone, tall enough to fill a Pro Max screen without cropping the edges
    r.resolution_x, r.resolution_y = 1080, 2400
    c.sensor_fit = "HORIZONTAL"
    view_w = W + .016
    view_h = view_w * 2400 / 1080
    cy = TOP + .024 - view_h / 2
else:
    # desktops: the notebook in the middle, the desk and the pencil on either side
    r.resolution_x, r.resolution_y = 2400, 1500
    c.sensor_fit = "HORIZONTAL"
    view_h = .52 * 1500 / 2400
    cy = TOP + .012 - view_h / 2
dist = 1.4
c.lens = 36 * dist / (view_w if CAM == "tall" else .52)
cam.location = (0, cy, dist)
cam.rotation_euler = (0, 0, 0)
r.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Base Contrast" if not NIGHT else "AgX - Medium High Contrast"
scene.view_settings.exposure = .45 if not NIGHT else .3
r.resolution_percentage = int(100 * SCALE)
r.image_settings.file_format = "PNG"
r.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED", OUT)
