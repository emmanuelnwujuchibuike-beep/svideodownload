# Hero pictures for ad.frenzsave.com (owner, 2026-12-12: the emmanuelstudio page-hero style, rendered in Blender, each
# matching what its page is for; ad. after download.). The same room as download.frenzsave.com — a plaster wall in
# morning sun, an oak shelf, Frenz blue and violet objects — so this script RUNS scripts/art/download-heroes.py's room,
# lights and camera and only adds its own scenes between them. The ad site has no dark theme: day only.
#
#   blender -b --factory-startup -P scripts/art/ad-heroes.py -- <out.png> <scene> day <wide|tall> [scale] [samples]
#   then: node scripts/art/ad-heroes-encode.mjs <folder>
#
# Scenes (lib/ads-site/hero-art.ts maps every page to one):
#   home pricing placements offers solutions guide apply contact location format goal interest
import os

SRC = open(os.path.join("scripts", "art", "download-heroes.py"), encoding="utf-8").read()
PRELUDE, REST = SRC.split("# ---- The scenes ----", 1)
CAMERA = "# ---- Camera and render" + REST.split("# ---- Camera and render", 1)[1]
# the ad scenes are wider than download.'s: on desktop the headline and its paragraph need the left half clear, so the
# wide camera pulls back a little and looks further left, putting each scene in about the right 50-95 % of the frame
for old, new in (("c.lens = 44", "c.lens = 33"), ("cx = X - .33", "cx = X - .64")):
    assert old in CAMERA, old
    CAMERA = CAMERA.replace(old, new)
# the download script refuses a scene it does not know; run its room with no scene of its own
exec(compile(PRELUDE, "download-heroes.py", "exec"))


def megaphone(x, y, z, m=FBLUE):
    """A small megaphone lying on the shelf, its bell toward the right, tipped up a little."""
    bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=.085, radius2=.03, depth=.22, end_fill_type="NOTHING", location=(x, y, z + .085), rotation=(0, rad(80), rad(-14)))
    bell = smooth(bpy.context.object)
    bell.data.materials.append(m)
    sol = bell.modifiers.new("s", "SOLIDIFY")
    sol.thickness = .003
    bell.data.materials.append(WHITE)
    sol.material_offset = 1
    tip = Vector((x, y, z + .085)) + Vector((.11, 0, .02))
    torus(.085, .006, (tip.x - .002, y - .027, tip.z - .004), (0, rad(80), rad(-14)), BRASS)
    cyl(.032, .07, (x - .14, y + .03, z + .065), INK, (0, rad(80), rad(-14)), 48, .004)  # the mouthpiece
    box((.026, .03, .08), (x - .08, y + .02, z + .03), INK, .006)  # the grip


def glyph(ch, x, y, z, size, m, rot=0):
    """A character in 3D (Blender's own font), standing on the wall side, facing the camera."""
    cu = bpy.data.curves.new("glyph", "FONT")
    cu.body, cu.size, cu.extrude, cu.bevel_depth = ch, size, .003, .0008
    cu.align_x, cu.align_y = "CENTER", "CENTER"
    o = bpy.data.objects.new("glyph", cu)
    o.location, o.rotation_euler = (x, y, z), (rad(90 - 4), rad(-rot), 0)
    o.data.materials.append(m)
    scene.collection.objects.link(o)
    return o


def coins(x, y, z, n):
    for i in range(n):
        cyl(.03, .006, (x + rnd.uniform(-.002, .002), y, z + .003 + i * .0062), BRASS, (0, 0, 0), 64, .0012)


def tag(x, z, w=.11, h=.16, m=None, rot=0):
    """A shop price tag hanging from a peg on a string: a card with a brass eyelet."""
    peg(x, z + .1, .05)
    tube([(x, -.055, z + .1), (x - .004, -.05, z + .06), (x, -.045, z + h / 2 + .012)], .0012, LINE, True)
    box((w, .004, h), (x, -.045, z), m or PAPER, .006, (rad(-4), 0, rad(rot)))
    torus(.009, .0025, (x, -.049, z + h / 2 - .018), (rad(90), 0, 0), BRASS)


def frame(x, z, w, h, scr, m=WALNUT):
    """A thin wooden picture frame on the wall with a glowing picture in it."""
    for dx, dz, sw, sh in ((0, h / 2, w + .02, .012), (0, -h / 2, w + .02, .012), (-w / 2, 0, .012, h), (w / 2, 0, .012, h)):
        box((sw, .02, sh), (x + dx, -.012, z + dz), m, .002)
    box((w, .002, h), (x, -.006, z), scr, 0)


def blocks(x, z, spec):
    """Wooden building blocks: (dx, level, size, material)."""
    for dx, lvl, s, m in spec:
        box((s, s, s), (x + dx, -.13, z + s / 2 + lvl), m, .004, (0, 0, rad(rnd.uniform(-8, 8))))


def gift(x, z, w=.2, h=.15):
    box((w, w * .8, h), (x, -.13, z + h / 2), FVIOLET, .006)
    box((w + .004, w * .8 + .004, .03), (x, -.13, z + h - .015), FVIOLET, .006)  # the lid
    box((.022, w * .8 + .008, h + .006), (x, -.13, z + h / 2), BRASS, .001)
    box((w + .008, .022, h + .006), (x, -.13, z + h / 2), BRASS, .001)
    for s in (-1, 1):  # the bow
        torus(.03, .008, (x + s * .028, -.13, z + h + .022), (rad(90), rad(s * 30), 0), BRASS)


def globe(x, z):
    """A desk globe on a brass meridian and walnut foot: blue oceans, pale land."""
    m, nt, b = mat("globe", .3, 0, BLUE, .6)
    n = node(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=6, Roughness=.55)
    nt.links.new(ramp(nt, n.outputs[0], [(.52, (.03, .08, .62)), (.56, (.86, .83, .74))]), b.inputs["Base Color"])
    cyl(.07, .02, (x, -.15, z + .01), WALNUT, (0, 0, 0), 64, .004)
    cyl(.008, .06, (x, -.15, z + .05), BRASS, (0, 0, 0), 24)
    g = sphere(.13, (x, -.15, z + .22), m)
    g.rotation_euler = (rad(23), 0, rad(30))
    torus(.145, .005, (x, -.15, z + .22), (0, rad(90), rad(-20)), BRASS)


def pin(x, z, h=.12):
    """A map pin standing on its point: a violet head on a chrome needle."""
    cyl(.003, h * .6, (x, -.15, z + h * .3), CHROME, (0, 0, 0), 16)
    sphere(.032, (x, -.15, z + h * .6 + .028), FVIOLET)


# ---- The scenes ------------------------------------------------------------------
if SHOT == "home":
    # Advertise where people download, create and scroll: a megaphone, a phone showing an ad, a plant.
    top = shelf(X, 1.22, 1.16)
    megaphone(X - .3, -.12, top)
    stand(X + .1, -.13, top)
    phone(X + .1, -.12, top + .022, -10, .1, .21)
    plant(X + .46, top, .28, .05)
    spot((X, 0, top + .15))
elif SHOT == "pricing":
    # Clear prices in US dollars: a price tag on a peg, a stack of coins, a receipt roll.
    top = shelf(X, 1.1, 1.0)
    tag(X - .04, 1.44, .17, .24, FBLUE, -5)
    glyph("$", X - .04, -.05, 1.43, .14, UI, -5)
    coins(X + .2, -.12, top, 11)
    coins(X + .28, -.1, top, 7)
    coins(X + .35, -.13, top, 4)
    cyl(.06, .12, (X - .3, -.12, top + .06), PAPER, (0, rad(90), 0), 64, .002)  # the receipt roll on its side
    cyl(.02, .125, (X - .3, -.12, top + .06), WHITE, (0, rad(90), 0), 32)
    box((.1, .002, .2), (X - .3, -.2, top + .001), PAPER, 0, (rad(-90), 0, 0))  # its tail across the shelf
    for i in range(5):
        box((.06 if i % 2 else .075, .0005, .004), (X - .3, -.21 - i * .03, top + .0025), LINE, 0, (0, 0, 0))
    spot((X, 0, 1.35))
    CENTRE_Z = 1.36
elif SHOT == "placements":
    # Every placement: framed screens on the wall in the shapes of the formats — a banner, a tall phone ad, a square.
    frame(X - .22, 1.58, .34, .1, screen("banner", BLUE, VIOLET, None, False))
    frame(X + .2, 1.5, .12, .22, screen("tall", VIOLET, BLUE))
    frame(X - .16, 1.32, .18, .18, screen("square", BLUE, (.6, .3, .1)))
    top = shelf(X, 1.12, .96)
    plant(X + .32, top, .24, .045)
    book(X - .36, top, .03, .2, .14, FBLUE)
    book(X - .32, top, .028, .18, .14, PAPER)
    spot((X, 0, 1.4))
    CENTRE_Z = 1.42
elif SHOT == "offers":
    # Offers running now: a gift box tied with brass, a percent tag hanging above it.
    top = shelf(X, 1.12, 1.0)
    gift(X - .1, top)
    gift(X + .14, top, .12, .09)
    tag(X + .3, 1.44, .15, .2, FBLUE, 6)
    glyph("%", X + .3, -.05, 1.43, .11, UI, 6)
    spot((X, 0, 1.3))
    CENTRE_Z = 1.36
elif SHOT == "solutions":
    # A plan for every kind of business: wooden building blocks, some in Frenz colours, stacked into a little tower.
    top = shelf(X, 1.12, 1.0)
    blocks(X, top, [(-.2, 0, .1, OAK), (-.09, 0, .1, FBLUE), (.02, 0, .1, OAK), (-.145, .1, .1, OAK), (-.035, .1, .1, FVIOLET), (-.09, .2, .1, OAK)])
    blocks(X + .24, top, [(0, 0, .07, FVIOLET), (.08, 0, .07, OAK)])
    plant(X - .38, top, .26, .045)
    spot((X, 0, 1.35))
    CENTRE_Z = 1.4
elif SHOT == "guide":
    # The advertising guide: an open book on a walnut rest and a brass compass beside it.
    top = shelf(X, 1.18, 1.1)
    for s in (-1, 1):
        box((.2, .006, .27), (X + s * .098, -.118, top + .15), PAPER, .001, (rad(-14), 0, rad(s * 10)))
        box((.205, .004, .275), (X + s * .1, -.108, top + .148), mat("cover", .5, 0, (.05, .09, .3))[0], .002, (rad(-14), 0, rad(s * 10)))
        for i in range(5):
            box((.12, .0005, .004), (X + s * .1, -.124 - .004 * i * .25, top + .22 - i * .03), LINE, 0, (rad(-14), 0, rad(s * 10)))
    box((.44, .05, .02), (X, -.15, top + .03), WALNUT, .004)
    box((.44, .012, .2), (X, -.06, top + .11), WALNUT, .004, (rad(-14), 0, 0))
    cyl(.05, .014, (X + .36, -.14, top + .007), BRASS, (0, 0, 0), 64, .003)
    cyl(.044, .002, (X + .36, -.14, top + .015), GLASS, (0, 0, 0), 64)
    box((.004, .07, .002), (X + .36, -.14, top + .012), FVIOLET, 0, (0, 0, rad(35)))
    spot((X, 0, top + .15))
elif SHOT == "apply":
    # Apply for a managed campaign: a clipboard with a form leaning on the wall, a pen, a mug.
    top = shelf(X, 1.08, 1.0)
    rot = (rad(-12), 0, 0)
    box((.24, .01, .33), (X - .04, -.06, top + .165), WALNUT, .006, rot)
    box((.21, .002, .28), (X - .04, -.068, top + .15), PAPER, 0, rot)
    box((.1, .016, .03), (X - .04, -.075, top + .31), CHROME, .004, rot)
    for i in range(6):
        box((.15 if i % 3 else .08, .0005, .004), (X - .06 + (.0 if i % 3 else -.035), -.072, top + .26 - i * .035), LINE, 0, rot)
        if i % 3 == 0:
            box((.012, .0005, .012), (X - .13, -.072, top + .26 - i * .035), UI_BLUE, 0, rot)
    tube([(X + .18, -.16, top + .006), (X + .32, -.12, top + .006)], .0045, FBLUE)
    cyl(.045, .1, (X + .3, -.08, top + .05), CERAMIC, (0, 0, 0), 64, .004)
    spot((X, 0, top + .2))
elif SHOT == "contact":
    # Talk to the team: a walnut letter rack on the wall with envelopes, a phone on the shelf below.
    z = 1.5
    box((.36, .06, .02), (X - .05, -.03, z - .1), WALNUT, .004)
    box((.36, .012, .12), (X - .05, -.06, z - .05), WALNUT, .004)
    for i, (dx, m) in enumerate(((-.1, PAPER), (-.03, mat("env-blue", .8, 0, (.55, .65, .95))[0]), (.05, PAPER))):
        box((.16, .003, .11), (X - .05 + dx, -.04 + i * .006, z + .02 + i * .02), m, .002, (rad(-6), 0, rad(rnd.uniform(-4, 4))))
        box((.16, .0005, .002), (X - .05 + dx, -.042 + i * .006, z + .025 + i * .02), LINE, 0, (rad(-6), 0, 0))
    top = shelf(X, 1.08, .9)
    stand(X + .2, -.13, top)
    phone(X + .2, -.12, top + .022, -10, .085, .18)
    plant(X - .3, top, .24, .045)
    spot((X, 0, 1.35))
    CENTRE_Z = 1.38
elif SHOT == "location":
    # Target countries and cities: a desk globe and a map pin.
    top = shelf(X, 1.08, 1.0)
    globe(X - .06, top)
    pin(X + .22, top, .14)
    book(X + .38, top, .2, .04, .14, FBLUE, True)
    book(X + .38, top + .04, .18, .03, .13, PAPER, True)
    spot((X, 0, 1.3))
    CENTRE_Z = 1.36
elif SHOT == "format":
    # Every ad format: a film reel, photo prints, a phone playing a video ad.
    top = shelf(X, 1.18, 1.1)
    cyl(.11, .028, (X - .3, -.12, top + .11), ALU, (rad(90), 0, 0), 96, .004)
    for k in range(5):
        a = rad(90 + k * 72)
        cyl(.024, .03, (X - .3 + math.cos(a) * .055, -.12, top + .11 + math.sin(a) * .055), MATTE, (rad(90), 0, 0), 32)
    stand(X + .04, -.13, top)
    phone(X + .04, -.12, top + .022, -10, .1, .21)
    prints(X + .26, top, 3)
    spot((X, 0, top + .15))
elif SHOT == "goal":
    # Reach a goal: a target on the wall with a dart in it, bar blocks rising on the shelf.
    tz = 1.56
    for i, (r, m) in enumerate(((.15, PAPER), (.12, FBLUE), (.09, PAPER), (.06, FVIOLET), (.03, PAPER))):
        cyl(r, .02 + i * .002, (X - .1, -.012 - i * .001, tz), m, (rad(90), 0, 0), 96, .002)
    tube([(X - .1, -.04, tz + .01), (X - .02, -.16, tz + .07)], .004, BRASS)
    for s in (-1, 1):
        box((.004, .04, .02), (X - .02, -.17, tz + .07 + s * .01), FVIOLET, 0, (rad(-30), 0, 0))
    top = shelf(X, 1.12, 1.0)
    for i, h in enumerate((.06, .1, .15, .21)):
        box((.05, .05, h), (X + .1 + i * .065, -.13, top + h / 2), FBLUE if i == 3 else OAK, .004)
    spot((X, 0, 1.4))
    CENTRE_Z = 1.42
elif SHOT == "interest":
    # Reach people by what they love: headphones on a peg, a camera, books and a plant.
    peg(X - .28, 1.6, .1)
    headphones(X - .28, -.1, 1.5, (0, 0, 0), True)
    top = shelf(X, 1.14, 1.06)
    box((.13, .07, .085), (X + .02, -.13, top + .0425), INK, .01)
    cyl(.032, .05, (X + .02, -.18, top + .045), MATTE, (rad(90), 0, 0), 64, .004)
    cyl(.024, .002, (X + .02, -.206, top + .045), GLASS, (rad(90), 0, 0), 48)
    box((.025, .02, .012), (X - .03, -.13, top + .091), BRASS, .002)
    book(X + .22, top, .03, .2, .14, FVIOLET)
    book(X + .26, top, .03, .18, .14, PAPER)
    book(X + .295, top, .028, .21, .14, FBLUE)
    plant(X + .45, top, .26, .045)
    spot((X, 0, 1.38))
    CENTRE_Z = 1.42
else:
    raise SystemExit(f"unknown scene {SHOT}")

exec(compile(CAMERA, "download-heroes.py", "exec"))
