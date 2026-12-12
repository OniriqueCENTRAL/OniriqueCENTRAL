# Fond de l'espace Art Solidaire (site/artsolidaire) : une bulle de ciel d'aube dans la nuit, un rocher, une silhouette
# qui lève un téléphone allumé (l'écoute de nuit de Nightline), une guirlande d'étoiles en papier et des lucioles.
#   blender -b -P tools/artsolidaire/scene.py -- <fond|devant> <sortie.png> <largeur> <hauteur> [échantillons]
# « fond » : toute la scène sauf la guirlande et les lucioles ; « devant » : elles seules, sur fond transparent
# (la page les fait bouger plus que le fond quand la souris bouge).
import bpy, bmesh, math, random, sys
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
MODE, OUT, W, H = args[0], args[1], int(args[2]), int(args[3])
SAMPLES = int(args[4]) if len(args) > 4 else 128
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.film_transparent = MODE == "devant"
try:
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Punchy"
except Exception:
    pass
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("HIP", "OPTIX", "CUDA", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if [d for d in prefs.devices if d.type != "CPU"]:
                for d in prefs.devices: d.use = d.type != "CPU"
                sc.cycles.device = "GPU"
                print("GPU :", kind)
                break
        except TypeError:
            pass
except Exception as e:
    print("CPU", e)


def coll(name):
    c = bpy.data.collections.new(name)
    sc.collection.children.link(c)
    return c


FOND, DEVANT = coll("fond"), coll("devant")


def link(obj, c):
    for u in obj.users_collection: u.objects.unlink(obj)
    c.objects.link(obj)
    return obj


def mat(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(build(nt), out.inputs[0])
    return m


def principled(color, rough=0.6, emit=None, strength=0.0):
    def b(nt):
        p = nt.nodes.new("ShaderNodeBsdfPrincipled")
        p.inputs["Base Color"].default_value = (*color, 1)
        p.inputs["Roughness"].default_value = rough
        if emit:
            p.inputs["Emission Color"].default_value = (*emit, 1)
            p.inputs["Emission Strength"].default_value = strength
        return p.outputs[0]
    return b


def emission(color, strength):
    def b(nt):
        e = nt.nodes.new("ShaderNodeEmission")
        e.inputs[0].default_value = (*color, 1)
        e.inputs[1].default_value = strength
        return e.outputs[0]
    return b


def ramp(nt, stops):
    r = nt.nodes.new("ShaderNodeValToRGB")
    els = r.color_ramp.elements
    els[0].position, els[0].color = stops[0][0], (*stops[0][1], 1)
    els[1].position, els[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        e = els.new(pos)
        e.color = (*col, 1)
    return r


def node(nt, kind, op=None, **inputs):
    n = nt.nodes.new(kind)
    if op: n.operation = op
    for k, v in inputs.items(): n.inputs[int(k[1:]) if k[0] == "i" else k].default_value = v
    return n


def hexa(h):  # couleur sRGB -> linéaire
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def fondu(nt, couleur, force, facteur):
    """Émission qui s'efface vers le transparent selon « facteur » (0 : rien, 1 : pleine)."""
    e = node(nt, "ShaderNodeEmission", i0=(*couleur, 1), i1=force)
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mx = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(facteur, mx.inputs[0]); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(e.outputs[0], mx.inputs[2])
    return mx.outputs[0]


# --- Ciel de nuit : dégradé indigo, voile violet et étoiles -------------------------------------------------------
world = bpy.data.worlds.new("nuit")
sc.world = world
world.use_nodes = True
nt = world.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
tc = nt.nodes.new("ShaderNodeTexCoord")
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
nt.links.new(tc.outputs["Generated"], sep.inputs[0])
mr = node(nt, "ShaderNodeMapRange", i1=-0.3, i2=0.8)
nt.links.new(sep.outputs[2], mr.inputs[0])
grad = ramp(nt, [(0.0, hexa("05061a")), (0.45, hexa("1d1258")), (0.62, hexa("0b0c33")), (1.0, hexa("03040f"))])
nt.links.new(mr.outputs[0], grad.inputs[0])
voile = node(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=8.0, Roughness=0.6)
nt.links.new(tc.outputs["Generated"], voile.inputs[0])
voile_c = ramp(nt, [(0.5, (0, 0, 0)), (0.72, hexa("3a1670"))])
nt.links.new(voile.outputs[0], voile_c.inputs[0])
vor = node(nt, "ShaderNodeTexVoronoi", Scale=220.0)
nt.links.new(tc.outputs["Generated"], vor.inputs[0])
pts = node(nt, "ShaderNodeMapRange", i1=0.0, i2=0.05, i3=1.0, i4=0.0)
nt.links.new(vor.outputs["Distance"], pts.inputs[0])
dens = node(nt, "ShaderNodeTexNoise", Scale=30.0)
nt.links.new(tc.outputs["Generated"], dens.inputs[0])
dmask = node(nt, "ShaderNodeMath", "GREATER_THAN", i1=0.5)
nt.links.new(dens.outputs[0], dmask.inputs[0])
star = node(nt, "ShaderNodeMath", "MULTIPLY")
nt.links.new(pts.outputs[0], star.inputs[0]); nt.links.new(dmask.outputs[0], star.inputs[1])
star2 = node(nt, "ShaderNodeMath", "MULTIPLY", i1=7.0)
nt.links.new(star.outputs[0], star2.inputs[0])
a1 = nt.nodes.new("ShaderNodeMix"); a1.data_type = "RGBA"; a1.blend_type = "ADD"; a1.inputs[0].default_value = 1
nt.links.new(grad.outputs[0], a1.inputs[6]); nt.links.new(voile_c.outputs[0], a1.inputs[7])
a2 = nt.nodes.new("ShaderNodeMix"); a2.data_type = "RGBA"; a2.blend_type = "ADD"; a2.inputs[0].default_value = 1
nt.links.new(a1.outputs[2], a2.inputs[6]); nt.links.new(star2.outputs[0], a2.inputs[7])
bg = nt.nodes.new("ShaderNodeBackground")
nt.links.new(a2.outputs[2], bg.inputs[0])
out = nt.nodes.new("ShaderNodeOutputWorld")
nt.links.new(bg.outputs[0], out.inputs[0])

# --- La bulle : un disque de ciel d'aube vu en fish-eye, nuages roses, bord lumineux ------------------------------
R, CENTRE = 10.5, Vector((1.6, 9.0, 10.2))
bpy.ops.mesh.primitive_circle_add(vertices=256, radius=R, fill_type="NGON", location=CENTRE, rotation=(math.pi / 2, 0, 0))
disque = link(bpy.context.object, FOND)


def aube(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    ln = node(nt, "ShaderNodeVectorMath", "LENGTH")
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    k = node(nt, "ShaderNodeMath", "MULTIPLY_ADD", i1=0.07, i2=1.0)  # fish-eye : les coordonnées s'étirent au bord
    nt.links.new(ln.outputs["Value"], k.inputs[0])
    sc_ = node(nt, "ShaderNodeVectorMath", "SCALE")
    nt.links.new(tc.outputs["Object"], sc_.inputs[0]); nt.links.new(k.outputs[0], sc_.inputs["Scale"])
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.11, 0.26, 0.11)
    nt.links.new(sc_.outputs[0], mp.inputs[0])
    nz = node(nt, "ShaderNodeTexNoise", Scale=1.6, Detail=12.0, Roughness=0.62, Distortion=0.35)
    nt.links.new(mp.outputs[0], nz.inputs[0])
    nuages = ramp(nt, [(0.48, (0, 0, 0)), (0.6, (0.6, 0.6, 0.6)), (0.72, (1, 1, 1))])
    nt.links.new(nz.outputs[0], nuages.inputs[0])
    hz = node(nt, "ShaderNodeMapRange", i1=-R, i2=R)
    nt.links.new(sep.outputs[1], hz.inputs[0])  # disque tourné : l'axe Y local monte
    ciel = ramp(nt, [(0.0, hexa("ff8fb8")), (0.22, hexa("ff7fc4")), (0.45, hexa("6aa6ff")), (1.0, hexa("0e4fe0"))])
    nt.links.new(hz.outputs[0], ciel.inputs[0])
    teinte = ramp(nt, [(0.0, hexa("ffc6e6")), (0.5, hexa("ffb8e0")), (1.0, hexa("f4f0ff"))])
    nt.links.new(hz.outputs[0], teinte.inputs[0])
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
    nt.links.new(nuages.outputs[0], mix.inputs[0])
    nt.links.new(ciel.outputs[0], mix.inputs[6]); nt.links.new(teinte.outputs[0], mix.inputs[7])
    # Bord de sphère : plus sombre et violet près du bord.
    bord = node(nt, "ShaderNodeMapRange", i1=R * 0.7, i2=R)
    nt.links.new(ln.outputs["Value"], bord.inputs[0])
    pw = node(nt, "ShaderNodeMath", "POWER", i1=2.0)
    nt.links.new(bord.outputs[0], pw.inputs[0])
    vig = nt.nodes.new("ShaderNodeMix"); vig.data_type = "RGBA"; vig.blend_type = "MULTIPLY"
    nt.links.new(pw.outputs[0], vig.inputs[0])
    nt.links.new(mix.outputs[2], vig.inputs[6])
    vig.inputs[7].default_value = (*hexa("5a3cc8"), 1)
    e = node(nt, "ShaderNodeEmission", i1=1.5)
    nt.links.new(vig.outputs[2], e.inputs[0])
    return e.outputs[0]


disque.data.materials.append(mat("aube", aube))
bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=0.09, major_segments=256, minor_segments=12,
                                 location=CENTRE - Vector((0, 0.05, 0)), rotation=(math.pi / 2, 0, 0))
link(bpy.context.object, FOND).data.materials.append(mat("anneau", emission(hexa("ffe6f6"), 18)))


def halo(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ln = node(nt, "ShaderNodeVectorMath", "LENGTH")
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    mr = node(nt, "ShaderNodeMapRange", i1=R, i2=R * 1.25, i3=1.0, i4=0.0)
    nt.links.new(ln.outputs["Value"], mr.inputs[0])
    pw = node(nt, "ShaderNodeMath", "POWER", i1=2.5)
    nt.links.new(mr.outputs[0], pw.inputs[0])
    return fondu(nt, hexa("ff8fd2"), 1.6, pw.outputs[0])


bpy.ops.mesh.primitive_circle_add(vertices=256, radius=R * 1.3, fill_type="NGON", location=CENTRE + Vector((0, 0.3, 0)), rotation=(math.pi / 2, 0, 0))
link(bpy.context.object, FOND).data.materials.append(mat("halo", halo))

# --- Le rocher : un pic de pierre cassante ------------------------------------------------------------------------
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=7, radius=1)
roc = link(bpy.context.object, FOND)
for v in roc.data.vertices:  # le haut se resserre en pic
    if v.co.z > -0.2:
        f = 1 - 0.62 * (v.co.z + 0.2) / 1.2
        v.co.x, v.co.y = v.co.x * f, v.co.y * f
roc.scale = (9.5, 6.0, 7.2)
roc.location = (-0.4, 0.5, -3.4)
for basis, size, strength in (("VORONOI_CRACKLE", 1.6, 0.32), ("BLENDER_ORIGINAL", 0.6, 0.1)):
    t = bpy.data.textures.new(basis, "CLOUDS")
    t.noise_basis, t.noise_type, t.noise_scale, t.noise_depth = basis, "HARD_NOISE", size, 3
    d = roc.modifiers.new(basis, "DISPLACE")
    d.texture, d.strength, d.texture_coords = t, strength, "LOCAL"


def pierre(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = node(nt, "ShaderNodeTexNoise", Scale=9.0, Detail=14.0)
    nt.links.new(tc.outputs["Object"], nz.inputs[0])
    bump = node(nt, "ShaderNodeBump", Strength=0.6)
    nt.links.new(nz.outputs[0], bump.inputs["Height"])
    col = ramp(nt, [(0.3, hexa("121218")), (0.55, hexa("2a2933")), (0.75, hexa("4a4652"))])
    nt.links.new(nz.outputs[0], col.inputs[0])
    p = nt.nodes.new("ShaderNodeBsdfPrincipled")
    p.inputs["Roughness"].default_value = 0.5
    p.inputs["Specular IOR Level"].default_value = 0.7
    nt.links.new(col.outputs[0], p.inputs["Base Color"])
    nt.links.new(bump.outputs[0], p.inputs["Normal"])
    return p.outputs[0]


roc.data.materials.append(mat("pierre", pierre))

dg = bpy.context.evaluated_depsgraph_get()
ev = roc.evaluated_get(dg)
me = ev.to_mesh()
pts_ = [roc.matrix_world @ v.co for v in me.vertices]
haut = max((p for p in pts_ if abs(p.x - 0.4) < 1.5 and abs(p.y) < 2.0), key=lambda p: p.z)
ev.to_mesh_clear()

# --- La silhouette : debout, un bras levé, un téléphone allumé dans la main ---------------------------------------
noir = mat("silhouette", principled(hexa("0c0b12"), 0.8))
pieds = haut + Vector((0, 0, -0.1))
TAILLE = 1.35


def piece(op, loc, rot=(0, 0, 0), **kw):
    op(location=pieds + Vector(loc) * TAILLE, rotation=rot, **kw)
    o = link(bpy.context.object, FOND)
    o.scale = o.scale * TAILLE
    o.data.materials.append(noir)
    return o


piece(bpy.ops.mesh.primitive_cylinder_add, (-0.12, 0, 0.42), radius=0.08, depth=0.85)
piece(bpy.ops.mesh.primitive_cylinder_add, (0.12, 0, 0.42), radius=0.08, depth=0.85)
piece(bpy.ops.mesh.primitive_cone_add, (0, 0, 1.18), radius1=0.34, radius2=0.22, depth=0.8)  # manteau
piece(bpy.ops.mesh.primitive_uv_sphere_add, (0, 0.03, 1.76), radius=0.2, scale=(1, 1, 0.9))  # capuche
piece(bpy.ops.mesh.primitive_cylinder_add, (-0.3, 0, 1.2), (0, 0.25, 0), radius=0.06, depth=0.7)  # bras le long du corps
piece(bpy.ops.mesh.primitive_cylinder_add, (0.36, 0, 1.82), (0, -0.5, 0), radius=0.06, depth=0.75)  # bras levé
main = pieds + Vector((0.55, -0.02, 2.2)) * TAILLE
bpy.ops.mesh.primitive_cube_add(size=1, location=main, scale=(0.12, 0.016, 0.22))
link(bpy.context.object, FOND).data.materials.append(mat("ecran", emission(hexa("dff1ff"), 40)))
bpy.ops.object.light_add(type="POINT", location=main + Vector((0, -0.3, 0.05)))
lum = link(bpy.context.object, FOND)
lum.data.energy, lum.data.color, lum.data.shadow_soft_size = 90, hexa("cfe8ff"), 0.05


def lueur(nt):
    lw = node(nt, "ShaderNodeLayerWeight", i0=0.15)
    inv = node(nt, "ShaderNodeMath", "SUBTRACT", i0=1.0)
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    pw = node(nt, "ShaderNodeMath", "POWER", i1=3.0)
    nt.links.new(inv.outputs[0], pw.inputs[0])
    fa = node(nt, "ShaderNodeMath", "MULTIPLY", i1=0.45)
    nt.links.new(pw.outputs[0], fa.inputs[0])
    return fondu(nt, hexa("bfe0ff"), 4.0, fa.outputs[0])


bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=main)
link(bpy.context.object, FOND).data.materials.append(mat("lueur", lueur))

# --- Lumières : contre-jour rose venu de la bulle, appoint bleu froid de face ------------------------------------
bpy.ops.object.light_add(type="AREA", location=(1.0, 5.0, 5.5), rotation=(math.radians(-78), 0, 0))
contre = bpy.context.object
contre.data.energy, contre.data.size, contre.data.color = 9000, 14, hexa("ff8fcf")
bpy.ops.object.light_add(type="SUN", rotation=(math.radians(70), 0, math.radians(-25)))
sun = bpy.context.object
sun.data.energy, sun.data.color, sun.data.angle = 1.8, hexa("8fa6ff"), 0.2

# --- La guirlande d'étoiles en papier et les lucioles (calque « devant ») ----------------------------------------
corde = mat("corde", principled((0.85, 0.83, 0.8), 0.9))
papier = mat("papier", principled(hexa("ffd21f"), 0.75, hexa("ffc21a"), 1.4))
Y0 = -8.0
fil = lambda x: 12.4 + 3.2 * (x / 15.0) ** 2
crv = bpy.data.curves.new("guirlande", "CURVE")
crv.dimensions, crv.bevel_depth, crv.bevel_resolution = "3D", 0.035, 3
sp = crv.splines.new("POLY")
xs = [x * 0.5 for x in range(-38, 39)]
sp.points.add(len(xs) - 1)
for p, x in zip(sp.points, xs):
    p.co = (x, Y0 + 0.4 * math.sin(x * 0.4), fil(x), 1)
o = bpy.data.objects.new("guirlande", crv)
DEVANT.objects.link(o)
o.data.materials.append(corde)


def etoile(rayon, branches=8):
    me = bpy.data.meshes.new("etoile")
    bm = bmesh.new()
    vs = [bm.verts.new((math.cos(math.pi * i / branches) * (rayon if i % 2 == 0 else rayon * 0.45), 0,
                        math.sin(math.pi * i / branches) * (rayon if i % 2 == 0 else rayon * 0.45))) for i in range(branches * 2)]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0.06, 0))
    bm.to_mesh(me)
    bm.free()
    return me


for x, taille, fil_l in ((-11.5, 1.25, 1.0), (-6.5, 0.95, 0.6), (-2.0, 1.4, 1.3), (2.6, 0.85, 0.7), (7.2, 1.2, 1.1), (11.8, 1.0, 0.5)):
    y, z = Y0 + 0.4 * math.sin(x * 0.4), fil(x)
    s = bpy.data.objects.new("etoile", etoile(taille, random.choice((7, 8, 9))))
    s.location = (x, y, z - fil_l - taille)
    s.rotation_euler = (random.uniform(-0.3, 0.3), 0, random.uniform(-0.4, 0.4))
    DEVANT.objects.link(s)
    s.data.materials.append(papier)
    c2 = bpy.data.curves.new("fil", "CURVE")
    c2.dimensions, c2.bevel_depth = "3D", 0.02
    s2 = c2.splines.new("POLY"); s2.points.add(1)
    s2.points[0].co, s2.points[1].co = (x, y, z, 1), (x, y, z - fil_l - taille * 0.6, 1)
    f2 = bpy.data.objects.new("fil", c2)
    DEVANT.objects.link(f2)
    f2.data.materials.append(corde)

luciole = mat("luciole", emission(hexa("ffd98a"), 30))
for _ in range(46):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=random.uniform(0.03, 0.08),
                                         location=(random.uniform(-15, 15), random.uniform(-14, 3), random.uniform(0.5, 14)))
    link(bpy.context.object, DEVANT).data.materials.append(luciole)

# --- Caméra -------------------------------------------------------------------------------------------------------
cam_data = bpy.data.cameras.new("camera")
cam_data.lens = 32
cam = bpy.data.objects.new("camera", cam_data)
sc.collection.objects.link(cam)
cam.location = (0.4, -34, 6.5)
cam.rotation_euler = (Vector((0.4, 0, 8.6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
sc.camera = cam

if MODE == "devant":
    FOND.hide_render = True
else:
    DEVANT.hide_render = True
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("rendu :", OUT)
