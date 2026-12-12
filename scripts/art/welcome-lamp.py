# The pendant lamp at the top of the "Create your profile" page (owner, 2026-12-12: "put a realistic lamp at the top of
# the page so it feels like it's the lamp that's lighting up the page … the lamp should be like it's on the roof").
#
# A brass ceiling rose at the very top edge (the roof), a black fabric cord, and a deep dome shade — matte black outside,
# brushed brass inside — with a warm frosted bulb glowing in its mouth. Seen from a little below, on a transparent
# ground, so the page draws it over the notebook. The light it throws is in the notebook render
# (scripts/art/welcome-notebook.py); the flash on a wrong entry is CSS over this picture.
#
#   blender -b --factory-startup -P scripts/art/welcome-lamp.py -- <out.png> <day|night> [scale] [samples]
import bpy, math, sys
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
OUT, MOOD = a[:2]
SCALE = float(a[2]) if len(a) > 2 else 1
SAMPLES = int(a[3]) if len(a) > 3 else 96
NIGHT = MOOD == "night"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rad = math.radians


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


def brushed(name, colour, rough=.28):
    """Brushed metal: fine streaks in the roughness, turned around the lamp's axis."""
    m, nt, b = mat(name, rough, 1, colour)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (400, 400, 2)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 1.2
    n.inputs["Detail"].default_value = 6
    nt.links.new(mp.outputs[0], n.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = rough * .7, rough * 1.3
    nt.links.new(n.outputs[0], mr.inputs["Value"])
    nt.links.new(mr.outputs[0], b.inputs["Roughness"])
    return m


BRASS = brushed("brass", (.72, .5, .22), .22)
BLACK = mat("powder-black", .42, 0, (.012, .012, .014), .15)[0]
CORD = mat("cord", .8, 0, (.015, .015, .017))[0]
BULB = mat("bulb", .3, 0, (1, .85, .6), 0, 30 if NIGHT else 22, (1, .72, .42), .2)[0]


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def lathe(name, profile, m, segs=128):
    """A body of revolution around z from a (radius, z) profile — the shade, the rose, the bulb."""
    verts, faces = [], []
    n = len(profile)
    for i in range(segs):
        ang = 2 * math.pi * i / segs
        for r, z in profile:
            verts.append((r * math.cos(ang), r * math.sin(ang), z))
    for i in range(segs):
        j = (i + 1) % segs
        for k in range(n - 1):
            faces.append((i * n + k, j * n + k, j * n + k + 1, i * n + k + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return smooth(o)


# ---- The lamp: z up, the ceiling at z = 0 --------------------------------------------
CEIL = 0
lathe("rose", [(0, CEIL), (.055, CEIL), (.056, CEIL - .006), (.05, CEIL - .02), (.012, CEIL - .024), (0, CEIL - .024)], BRASS)
DROP = .3  # cord length
bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.0032, depth=DROP, location=(0, 0, CEIL - .024 - DROP / 2))
smooth(bpy.context.object).data.materials.append(CORD)
top = CEIL - .024 - DROP
lathe("grip", [(0, top + .03), (.009, top + .03), (.011, top + .01), (.016, top), (.016, top - .045), (0, top - .045)], BRASS)
# the dome: a deep bell, outer black, inner brass (two shells with a rolled brass lip)
z0 = top - .04
# a smooth bell: 40 points from the neck to the mouth
outer = []
for i in range(41):
    t = i / 40
    outer.append((.02 + .165 * math.sin(t * math.pi / 2) ** .8, z0 - .2 * t ** 1.25))
s1 = lathe("shade-out", outer, BLACK)
s1.modifiers.new("s", "SOLIDIFY").thickness = .0015
inner = [(r - .002, z - .001) for r, z in outer]
s2 = lathe("shade-in", inner, BRASS)
s2.data.polygons.foreach_set("use_smooth", [True] * len(s2.data.polygons))
for p in s2.data.polygons:  # face the brass inward
    p.flip()
bpy.ops.mesh.primitive_torus_add(major_radius=.185, minor_radius=.0035, major_segments=160, minor_segments=16, location=(0, 0, z0 - .2))
smooth(bpy.context.object).data.materials.append(BRASS)
# the bulb: a frosted globe in a brass holder, its lower half showing below the shade's mouth
lathe("holder", [(0, z0 - .03), (.022, z0 - .03), (.022, z0 - .08), (0, z0 - .08)], BRASS)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=.058, location=(0, 0, z0 - .145))
smooth(bpy.context.object).data.materials.append(BULB)
glow = bpy.data.lights.new("glow", "POINT")
glow.energy, glow.color, glow.shadow_soft_size = (40 if NIGHT else 30), (1, .72, .42), .05
go = bpy.data.objects.new("glow", glow)
go.location = (0, 0, z0 - .145)
scene.collection.objects.link(go)

# the room: a soft key from the front-left so the black shade shows its curve, a dim fill; the ceiling unseen
key = bpy.data.lights.new("key", "AREA")
key.size, key.energy, key.color = 1.2, (22 if NIGHT else 40), ((.5, .6, 1) if NIGHT else (1, .97, .92))
ko = bpy.data.objects.new("key", key)
ko.location = (-1.2, -1.6, -.2)
ko.rotation_euler = (Vector((0, 0, -.5)) - ko.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(ko)
bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, CEIL + .0005))
ceil = bpy.context.object
ceil.data.materials.append(mat("ceiling", .9, 0, (.8, .78, .75) if not NIGHT else (.05, .05, .06))[0])
ceil.visible_camera = False
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (.5, .55, .7, 1) if NIGHT else (.85, .88, .95, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = .08 if NIGHT else .45

# ---- Camera: a little below the shade, the ceiling rose at the top edge ----------------
c = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", c)
scene.collection.objects.link(cam)
scene.camera = cam
c.sensor_fit = "VERTICAL"
c.sensor_height = 24
c.lens = 52
# the frame runs from the ceiling (its top edge) to just under the bulb: the lamp hangs from the top of the screen
target = Vector((0, 0, -.305))
cam.location = (0, -1.45, -.74)  # a little below the shade's mouth: the brass inside and the bulb show
cam.rotation_euler = (target - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
r = scene.render
r.resolution_x, r.resolution_y = 800, 1000
r.film_transparent = True
r.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Base Contrast"
r.resolution_percentage = int(100 * SCALE)
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGBA"
r.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED", OUT)
