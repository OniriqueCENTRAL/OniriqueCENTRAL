# Fond de l'espace Art Solidaire (site/artsolidaire) : le toit d'un immeuble, juste avant l'aube, au-dessus d'une ville
# qui dort encore. Quelqu'un est assis sur le muret, capuche relevée, téléphone allumé (l'écoute
# de nuit de Nightline). Clins d'œil à leurs pochettes, sans les recopier : le ciel rose et bleu, la grosse lune au halo
# rose, la guirlande d'étoiles en papier, l'écharpe rose au vent de « Là où fleurissent les pierres ». Pas de texte
# ni d'enseigne dans l'image, à leur demande.
#   blender -b -P tools/artsolidaire/scene.py -- <vue> <sortie.png> <largeur> <hauteur> [échantillons]
# Le 6e argument choisit l'angle (profil, contre-plongee, large, face, dos). Mode « film » : le fond en boucle de 8 s
# (écharpe au vent, nuages qui passent, étoiles qui scintillent), une image PNG par pas dans le dossier <sortie> ; le
# 7e argument, « 1:192 » par exemple, limite les images rendues. La première image est exactement le « fond ».
# Modes : « fond » (tout sauf la guirlande et les
# poussières), « devant » (elles seules, sur fond transparent : la page les fait bouger plus que le fond), « apercu »
# (tout ensemble), et « perso-a » à « perso-d » (gros plans du personnage sous quatre angles,
# pour vérifier que rien ne dépasse).
import bpy, bmesh, math, random, sys
from mathutils import Vector, Euler, Matrix, noise
from mathutils.geometry import intersect_point_line

args = sys.argv[sys.argv.index("--") + 1:]
MODE, OUT, W, H = args[0], args[1], int(args[2]), int(args[3])
SAMPLES = int(args[4]) if len(args) > 4 else 128
random.seed(7)
IMAGES = 192  # la boucle du film : 8 s à 24 images/s

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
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


def link(obj, c=None):
    c = c or FOND
    for u in obj.users_collection: u.objects.unlink(obj)
    c.objects.link(obj)
    return obj


def mat(name, build, volume=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(build(nt), out.inputs[1 if volume else 0])
    return m


def node(nt, kind, op=None, **inputs):
    n = nt.nodes.new(kind)
    if op: n.operation = op
    for k, v in inputs.items(): n.inputs[int(k[1:]) if k[0] == "i" else k].default_value = v
    return n


def calc(nt, op, a, b=None, c=None):  # une opération mathématique ; a, b, c : sortie de nœud ou nombre
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        nt.links.new(v, n.inputs[i]) if hasattr(v, "links") else setattr(n.inputs[i], "default_value", v)
    return n.outputs[0]


def principled(color, rough=0.6, emit=None, strength=0.0, **extra):
    def b(nt):
        p = nt.nodes.new("ShaderNodeBsdfPrincipled")
        p.inputs["Base Color"].default_value = (*color, 1)
        p.inputs["Roughness"].default_value = rough
        for k, v in extra.items(): p.inputs[k].default_value = v
        if emit:
            p.inputs["Emission Color"].default_value = (*emit, 1)
            p.inputs["Emission Strength"].default_value = strength
        return p.outputs[0]
    return b


def emission(color, strength):
    def b(nt):
        return node(nt, "ShaderNodeEmission", i0=(*color, 1), i1=strength).outputs[0]
    return b


def ramp(nt, stops, interp="LINEAR"):
    r = nt.nodes.new("ShaderNodeValToRGB")
    r.color_ramp.interpolation = interp
    els = r.color_ramp.elements
    els[0].position, els[0].color = stops[0][0], (*stops[0][1], 1)
    els[1].position, els[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        e = els.new(pos)
        e.color = (*col, 1)
    return r


def mix_rgb(nt, fac, a, b, blend="MIX"):
    m = nt.nodes.new("ShaderNodeMix"); m.data_type = "RGBA"; m.blend_type = blend
    for i, v in ((0, fac), (6, a), (7, b)):
        nt.links.new(v, m.inputs[i]) if hasattr(v, "links") else setattr(m.inputs[i], "default_value", v)
    return m.outputs[2]


def hexa(h):  # couleur sRGB -> linéaire
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def rgba(h): return (*hexa(h), 1)


def boite(x0, x1, y0, y1, z0, z1, materiau, c=None, biseau=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), scale=(x1 - x0, y1 - y0, z1 - z0))
    o = link(bpy.context.object, c)
    o.data.materials.append(materiau)
    if biseau:
        bpy.ops.object.transform_apply(scale=True)
        b = o.modifiers.new("biseau", "BEVEL"); b.width, b.segments = biseau, 3
    return o


def cylindre(r, h, loc, materiau, rot=(0, 0, 0), c=None, verts=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = link(bpy.context.object, c)
    o.data.materials.append(materiau)
    return o


def sphere(r, loc, materiau, scale=(1, 1, 1), c=None, lisse=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=r, location=loc, scale=scale)
    o = link(bpy.context.object, c)
    o.data.materials.append(materiau)
    if lisse: bpy.ops.object.shade_smooth()
    return o


LOTS = {}


def lot(materiau):  # la ville est construite dans un seul maillage par matière : des milliers d'objets rendraient Blender très lent
    if materiau.name not in LOTS:
        bm = bmesh.new()
        LOTS[materiau.name] = (bm, materiau, bm.faces.layers.float.new("alea"))
    return LOTS[materiau.name]


def marque(materiau, verts, alea):
    lay = lot(materiau)[2]
    for f in {f for v in verts for f in v.link_faces}: f[lay] = alea


def l_boite(x0, x1, y0, y1, z0, z1, materiau, alea=0.0):
    bm = lot(materiau)[0]
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1)))
    marque(materiau, r["verts"], alea)


def l_cylindre(r, h, loc, materiau, verts=16, r2=None):
    bm = lot(materiau)[0]
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=h, matrix=Matrix.Translation(loc))


def l_sphere(r, loc, materiau, sz=1.0):
    bm = lot(materiau)[0]
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=r, matrix=Matrix.Translation(loc) @ Matrix.Diagonal((1, 1, sz, 1)))


def fin_lots():
    for nom, (bm, materiau, _) in LOTS.items():
        m = bpy.data.meshes.new(nom); bm.to_mesh(m); bm.free()
        o = bpy.data.objects.new(nom, m)
        FOND.objects.link(o)
        m.materials.append(materiau)


def az_el(az, el):  # direction depuis l'azimut (0 = droit devant, +Y ; positif = vers la droite) et la hauteur, en degrés
    az, el = math.radians(az), math.radians(el)
    return Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))


def lampe(kind, loc, energie, couleur, taille=0.05, vise=None):
    bpy.ops.object.light_add(type=kind, location=loc)
    l = bpy.context.object
    l.data.energy, l.data.color = energie, couleur
    if kind == "AREA": l.data.size = taille
    elif kind in ("POINT", "SPOT"): l.data.shadow_soft_size = taille
    if vise is not None: l.rotation_euler = (Vector(vise) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    l.visible_camera = False
    return l


# --- Les angles de vue : position, point visé, focale, lune (écart en degrés dans l'image, ou point à couvrir, taille)
# et sens du vent dans l'écharpe (pour qu'elle flotte en travers de l'image)
S = Vector((0.4, 2.95, 0.62))  # le point d'assise, sur la margelle


def P(x, y, z): return S + Vector((x, y, z))




VUE_ID = args[5] if len(args) > 5 else "contre-plongee"  # l’angle retenu pour la page
VUES_SCENE = {
    "profil": dict(cam=P(-3.3, 0.55, 0.72), vise=P(0.2, 1.25, 0.8), focale=35, lune=(-12, 13), r_lune=3.2, vent=(0.15, -1, 0.15)),
    "contre-plongee": dict(cam=P(-0.3, -2.2, -0.37), vise=P(0.05, 0.4, 0.72), focale=30, lune=P(0.02, 0.2, 0.93), r_lune=8.0, vent=(-1, -0.3, 0.12)),
    "large": dict(cam=P(-5.5, -5.5, 2.2), vise=P(1.2, 3.0, 0.2), focale=32, lune=(-14, 12), r_lune=3.0, vent=(-1, -0.3, 0.12)),
    "face": dict(cam=P(-1.15, 1.9, 0.78), vise=P(0.05, 0.1, 0.55), focale=40, lune=(-60, 10), r_lune=3.0, vent=(-1, -0.5, 0.12)),
    "dos": dict(cam=P(-1.5, -1.95, 0.4), vise=P(-1.5, -1.95, 0.4) + Vector((math.sin(math.radians(24)), math.cos(math.radians(24)), 0.04)), focale=28, lune=(-15, 12), r_lune=2.6, vent=(-1, -0.3, 0.12)),
}
VUE = VUES_SCENE[VUE_ID]
cam_pos = VUE["cam"]
_av = (VUE["vise"] - cam_pos).normalized()
_dr = _av.cross(Vector((0, 0, 1))).normalized()
_ht = _dr.cross(_av)
if isinstance(VUE["lune"], Vector):
    LUNE = (VUE["lune"] - cam_pos).normalized()
else:
    LUNE = (_av + _dr * math.tan(math.radians(VUE["lune"][0])) + _ht * math.tan(math.radians(VUE["lune"][1]))).normalized()
VENT = Vector(VUE["vent"]).normalized()

# --- Le ciel : aube rose et orangée derrière la ville, nuit indigo au-dessus, nuages, étoiles, lune ----------------
def temps_film(nt):  # un nœud qui va de 0 (première image) à 1 (l'image après la dernière) : le film boucle
    t = nt.nodes.new("ShaderNodeValue")
    t.outputs[0].default_value = 0.0
    for img, v in ((1, 0.0), (IMAGES + 1, 1.0)):
        t.outputs[0].default_value = v
        t.outputs[0].keyframe_insert("default_value", frame=img)
    for k in _cles(nt): k.interpolation = "LINEAR"
    t.outputs[0].default_value = 0.0
    return t.outputs[0]


def _cles(nt):  # les clés d'animation d'un arbre de nœuds (actions « en couches » depuis Blender 4.4)
    act = nt.animation_data.action
    if hasattr(act, "fcurves") and len(act.fcurves): return [k for fc in act.fcurves for k in fc.keyframe_points]
    return [k for lay in act.layers for st in lay.strips for cb in st.channelbags for fc in cb.fcurves for k in fc.keyframe_points]


def bruit_boucle(nt, coord, derive, temps, **reglages):  # bruit qui glisse de « derive » par boucle et revient à son départ
    def decal(k):
        sc_ = node(nt, "ShaderNodeVectorMath", "SCALE"); sc_.inputs[0].default_value = derive; nt.links.new(k, sc_.inputs["Scale"])
        a = node(nt, "ShaderNodeVectorMath", "ADD"); nt.links.new(coord, a.inputs[0]); nt.links.new(sc_.outputs[0], a.inputs[1])
        return a.outputs[0]
    n1 = node(nt, "ShaderNodeTexNoise", **reglages); nt.links.new(decal(temps), n1.inputs[0])
    n2 = node(nt, "ShaderNodeTexNoise", **reglages); nt.links.new(decal(calc(nt, "SUBTRACT", temps, 1.0)), n2.inputs[0])
    reste = calc(nt, "SUBTRACT", 1.0, temps)
    m = calc(nt, "ADD", calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", n1.outputs[0], 0.5), reste),
             calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", n2.outputs[0], 0.5), temps))
    ecart = calc(nt, "SQRT", calc(nt, "ADD", calc(nt, "MULTIPLY", reste, reste), calc(nt, "MULTIPLY", temps, temps)))
    return calc(nt, "ADD", calc(nt, "DIVIDE", m, ecart), 0.5)  # divisé par l'écart : le fondu ne ternit pas les nuages


CAP = 24
SOLEIL = az_el(CAP + 26, -3)
world = bpy.data.worlds.new("aube")
sc.world = world
world.use_nodes = True
nt = world.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
TEMPS = temps_film(nt)
tc = nt.nodes.new("ShaderNodeTexCoord")
dirn = node(nt, "ShaderNodeVectorMath", "NORMALIZE")
nt.links.new(tc.outputs["Generated"], dirn.inputs[0])
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
nt.links.new(dirn.outputs[0], sep.inputs[0])
el = sep.outputs[2]
haut = node(nt, "ShaderNodeMapRange", i1=-0.04, i2=0.8)
nt.links.new(el, haut.inputs[0])
ciel = ramp(nt, [(0.0, hexa("ff9fc2")), (0.05, hexa("ffc0d2")), (0.1, hexa("b9c8ff")), (0.2, hexa("6f7fe0")),
                 (0.38, hexa("2c2a8a")), (0.62, hexa("120c45")), (1.0, hexa("04041a"))])
nt.links.new(haut.outputs[0], ciel.inputs[0])
# lueur du soleil encore sous l'horizon
sh = Vector((SOLEIL.x, SOLEIL.y, 0)).normalized()
dsol = node(nt, "ShaderNodeVectorMath", "DOT_PRODUCT"); nt.links.new(dirn.outputs[0], dsol.inputs[0]); dsol.inputs[1].default_value = sh
dpos = calc(nt, "MAXIMUM", dsol.outputs["Value"], 0.0)
lueur = calc(nt, "POWER", dpos, 5.0)
bas = node(nt, "ShaderNodeMapRange", i1=0.3, i2=-0.02); nt.links.new(el, bas.inputs[0])
bas2 = calc(nt, "POWER", bas.outputs[0], 2.5)
glow = calc(nt, "MULTIPLY", lueur, bas2)
glow2 = calc(nt, "MULTIPLY", glow, 1.6)
c1 = mix_rgb(nt, glow2, ciel.outputs[0], rgba("ff9466"), "ADD")
# nuages : du bruit projeté sur un plafond, étirés vers l'horizon, éclairés du côté de l'aube
elc = calc(nt, "MAXIMUM", el, 0.025)
cb = nt.nodes.new("ShaderNodeCombineXYZ")
for i in range(3): nt.links.new(elc, cb.inputs[i])
plaf = node(nt, "ShaderNodeVectorMath", "DIVIDE"); nt.links.new(dirn.outputs[0], plaf.inputs[0]); nt.links.new(cb.outputs[0], plaf.inputs[1])
plaf2 = node(nt, "ShaderNodeVectorMath", "MULTIPLY"); nt.links.new(plaf.outputs[0], plaf2.inputs[0]); plaf2.inputs[1].default_value = (0.35, 0.9, 1)
nb = bruit_boucle(nt, plaf2.outputs[0], (0.45, 0.08, 0), TEMPS, Scale=0.55, Detail=8.0, Roughness=0.62)  # ils dérivent
nm = node(nt, "ShaderNodeMapRange", i1=0.5, i2=0.66); nt.links.new(nb, nm.inputs[0])
band = node(nt, "ShaderNodeMapRange", i1=0.015, i2=0.06); nt.links.new(el, band.inputs[0])
band2 = node(nt, "ShaderNodeMapRange", i1=0.42, i2=0.22); nt.links.new(el, band2.inputs[0])
nuage = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", nm.outputs[0], band.outputs[0]), band2.outputs[0])
nuage = calc(nt, "MULTIPLY", nuage, 0.9)
eclaire = calc(nt, "MINIMUM", calc(nt, "MULTIPLY", calc(nt, "POWER", dpos, 2.0), 1.4), 1.0)
coul_n = mix_rgb(nt, eclaire, rgba("43306e"), rgba("ff9aa6"))
c2 = mix_rgb(nt, nuage, c1, coul_n)
# étoiles, cachées par les nuages et éteintes près de l'horizon
vor = node(nt, "ShaderNodeTexVoronoi", Scale=300.0)
nt.links.new(dirn.outputs[0], vor.inputs[0])
pts = node(nt, "ShaderNodeMapRange", i1=0.0, i2=0.04, i3=1.0, i4=0.0); nt.links.new(vor.outputs["Distance"], pts.inputs[0])
nuit = node(nt, "ShaderNodeMapRange", i1=0.15, i2=0.45); nt.links.new(el, nuit.inputs[0])
dens = node(nt, "ShaderNodeTexNoise", Scale=30.0); nt.links.new(dirn.outputs[0], dens.inputs[0])
etoiles = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", pts.outputs[0], nuit.outputs[0]), calc(nt, "GREATER_THAN", dens.outputs[0], 0.48))
etoiles = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", etoiles, calc(nt, "SUBTRACT", 1.0, nuage)), 5.0)
# chaque étoile scintille à sa phase (la couleur de sa cellule), trois fois par boucle
phase_e = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(vor.outputs["Color"], phase_e.inputs[0])
onde = calc(nt, "SINE", calc(nt, "MULTIPLY", calc(nt, "ADD", calc(nt, "MULTIPLY", TEMPS, 3.0), phase_e.outputs[0]), 2 * math.pi))
scint = calc(nt, "MULTIPLY_ADD", calc(nt, "SUBTRACT", onde, calc(nt, "SINE", calc(nt, "MULTIPLY", phase_e.outputs[0], 2 * math.pi))), 0.32, 1.0)
etoiles = calc(nt, "MULTIPLY", etoiles, calc(nt, "MAXIMUM", scint, 0.15))  # à l'image 1, l'éclat du fond fixe
c3 = mix_rgb(nt, 1.0, c2, etoiles, "ADD")
# la lune : une vraie sphère peinte dans le ciel (mers sombres, cratères creusés avec leur rebord, poussière fine),
# éclairée un peu de côté pour avoir du volume, un liseré rose, une couronne serrée puis un grand halo rose, et des fils
# de nuage, éclairés par elle, qui passent devant
R_LUNE = VUE["r_lune"]
LU = LUNE.cross(Vector((0, 0, 1))).normalized()  # la droite de la lune dans l'image
LV = LU.cross(LUNE).normalized()  # son haut
SR = math.sin(math.radians(R_LUNE))


def dir_dot(v):
    d = node(nt, "ShaderNodeVectorMath", "DOT_PRODUCT"); nt.links.new(dirn.outputs[0], d.inputs[0]); d.inputs[1].default_value = v
    return d.outputs["Value"]


def xyz(a, b, c):
    n = nt.nodes.new("ShaderNodeCombineXYZ")
    for i, v in enumerate((a, b, c)):
        nt.links.new(v, n.inputs[i]) if hasattr(v, "links") else setattr(n.inputs[i], "default_value", v)
    return n.outputs[0]


face = calc(nt, "GREATER_THAN", dir_dot(LUNE), 0.0)  # pas de seconde lune dans le dos de la caméra
mu, mv = calc(nt, "DIVIDE", dir_dot(LU), SR), calc(nt, "DIVIDE", dir_dot(LV), SR)  # en rayons de lune, depuis son centre
rr = calc(nt, "SQRT", calc(nt, "ADD", calc(nt, "MULTIPLY", mu, mu), calc(nt, "MULTIPLY", mv, mv)))
mz = calc(nt, "SQRT", calc(nt, "MAXIMUM", calc(nt, "SUBTRACT", 1.0, calc(nt, "MULTIPLY", rr, rr)), 0.0))
bord = node(nt, "ShaderNodeMapRange", i1=1.004, i2=0.993); nt.links.new(rr, bord.inputs[0])
disque = calc(nt, "MULTIPLY", bord.outputs[0], face)
sph = xyz(mu, mv, mz)  # le point de la sphère vu à cet endroit : les textures s'écrasent vers le bord, comme une boule
LUM = Vector((0.5, -0.3, 0.81)).normalized()  # d'où vient la lumière sur la lune (en bas à droite, vers l'aube)


def cratere(coord, echelle, sans=0.35):  # relief d'un champ de cratères : 0 au fond, 0,5 à plat, 1 sur le rebord
    v = node(nt, "ShaderNodeTexVoronoi", Scale=echelle, Randomness=0.85); nt.links.new(coord, v.inputs[0])
    sep_c = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(v.outputs["Color"], sep_c.inputs[0])
    d = calc(nt, "DIVIDE", v.outputs["Distance"], calc(nt, "MULTIPLY_ADD", sep_c.outputs[0], 0.9, 0.35))
    garde = calc(nt, "GREATER_THAN", sep_c.outputs[1], sans)  # une part des cellules sans cratère
    h = ramp(nt, [(0.0, (0.08,) * 3), (0.2, (0.15,) * 3), (0.3, (0.95,) * 3), (0.42, (0.56,) * 3), (0.6, (0.5,) * 3)], "EASE")
    nt.links.new(d, h.inputs[0])
    return calc(nt, "ADD", calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", h.outputs[0], 0.5), garde), 0.5)


def decale(vec):
    a = node(nt, "ShaderNodeVectorMath", "ADD"); nt.links.new(sph, a.inputs[0]); a.inputs[1].default_value = vec
    return a.outputs[0]


relief, creux = 0.0, 1.0
for echelle, force_r, sans in ((2.6, 5.0, 0.45), (7.0, 3.6, 0.62), (17.0, 2.0, 0.78)):
    h0, h1 = cratere(sph, echelle, sans), cratere(decale(LUM * (0.012 / echelle * 3.2)), echelle, sans)
    relief = calc(nt, "ADD", relief, calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", h1, h0), force_r))  # le flanc vers la lumière s'éclaire
    creux = calc(nt, "MULTIPLY", creux, calc(nt, "MULTIPLY_ADD", h0, 0.22, 0.89))
mer = node(nt, "ShaderNodeTexNoise", Scale=1.1, Detail=2.5, Roughness=0.5); nt.links.new(sph, mer.inputs[0])
albedo = ramp(nt, [(0.5, hexa("fbf3ee")), (0.56, hexa("d3cad6")), (0.6, hexa("8a86a8")), (0.75, hexa("75739a"))])  # terres claires, mers bleutées
nt.links.new(mer.outputs[0], albedo.inputs[0])
grain = node(nt, "ShaderNodeTexNoise", Scale=40.0, Detail=10.0, Roughness=0.7); nt.links.new(sph, grain.inputs[0])
grain_f = node(nt, "ShaderNodeMapRange", i1=0.3, i2=0.7, i3=0.82, i4=1.08); nt.links.new(grain.outputs[0], grain_f.inputs[0])
lamb = node(nt, "ShaderNodeVectorMath", "DOT_PRODUCT"); nt.links.new(sph, lamb.inputs[0]); lamb.inputs[1].default_value = LUM
jour = calc(nt, "MULTIPLY_ADD", calc(nt, "POWER", calc(nt, "MAXIMUM", lamb.outputs["Value"], 0.0), 0.7), 0.8, 0.2)
eclat = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", jour, creux), grain_f.outputs[0]),
             calc(nt, "MAXIMUM", calc(nt, "ADD", 1.0, relief), 0.3))
peint = mix_rgb(nt, 1.0, albedo.outputs[0], eclat, "MULTIPLY")
peint = mix_rgb(nt, 1.0, peint, rgba("fff1f6"), "MULTIPLY")
lisere = calc(nt, "MULTIPLY", calc(nt, "POWER", calc(nt, "MINIMUM", rr, 1.0), 18.0), 0.25)
peint = mix_rgb(nt, lisere, peint, rgba("ff8fcf"), "ADD")
cendre = calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", 1.0, jour), 0.06)  # lumière cendrée bleutée côté ombre
peint = mix_rgb(nt, cendre, peint, rgba("6f7dff"), "ADD")
# couronne serrée blanc rosé, puis grand halo rose, seulement hors du disque
dehors = calc(nt, "MULTIPLY", calc(nt, "MAXIMUM", rr, 1.0), 1.0)
couronne = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", calc(nt, "POWER", dehors, -6.0), 0.75), face)
grand = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", calc(nt, "POWER", dehors, -1.7), 0.42), face)
c4 = mix_rgb(nt, grand, c3, rgba("ff5fb8"), "ADD")
c4 = mix_rgb(nt, couronne, c4, rgba("ffd8ec"), "ADD")
c5 = mix_rgb(nt, disque, c4, peint)
# fils de nuage étirés à l'horizontale, qui passent sur le bas de la lune : argentés près d'elle, violets plus loin
fil = bruit_boucle(nt, xyz(calc(nt, "MULTIPLY", mu, 0.32), calc(nt, "MULTIPLY", mv, 2.6), 0.4), (-0.6, 0, 0), TEMPS,
                   Scale=1.2, Detail=7.0, Roughness=0.6)  # ils glissent devant la lune
fil_d = node(nt, "ShaderNodeMapRange", i1=0.5, i2=0.72); nt.links.new(fil, fil_d.inputs[0])
bande = node(nt, "ShaderNodeMapRange", i1=-0.35, i2=0.0); nt.links.new(mv, bande.inputs[0])
bande2 = node(nt, "ShaderNodeMapRange", i1=0.7, i2=0.3); nt.links.new(mv, bande2.inputs[0])
loin = node(nt, "ShaderNodeMapRange", i1=4.5, i2=2.0); nt.links.new(rr, loin.inputs[0])
voile = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", fil_d.outputs[0], calc(nt, "MULTIPLY", bande.outputs[0], bande2.outputs[0])),
             calc(nt, "MULTIPLY", loin.outputs[0], face))
voile = calc(nt, "MULTIPLY", voile, 0.8)
argent = calc(nt, "MINIMUM", calc(nt, "POWER", dehors, -1.3), 1.0)
coul_f = mix_rgb(nt, argent, rgba("2a2152"), rgba("ffc6e4"))
c5 = mix_rgb(nt, voile, c5, coul_f)
force = calc(nt, "MULTIPLY_ADD", disque, calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", 1.0, voile), 1.6), 1.0)
bg = nt.nodes.new("ShaderNodeBackground")
nt.links.new(c5, bg.inputs[0]); nt.links.new(force, bg.inputs[1])
nt.links.new(bg.outputs[0], nt.nodes.new("ShaderNodeOutputWorld").inputs[0])


# --- La ville : immeubles variés, fenêtres allumées ou qui reflètent le ciel, toits encombrés, brume rose au loin ---
def brume(nt, surface, pos_z):  # mêle une surface à la brume selon la distance à la caméra (et la hauteur)
    cam = nt.nodes.new("ShaderNodeCameraData")
    dist = node(nt, "ShaderNodeMapRange", i1=40.0, i2=560.0); nt.links.new(cam.outputs["View Distance"], dist.inputs[0])
    d2 = calc(nt, "POWER", dist.outputs[0], 1.25)
    hz = node(nt, "ShaderNodeMapRange", i1=-45.0, i2=30.0); nt.links.new(pos_z, hz.inputs[0])
    teinte = ramp(nt, [(0.0, hexa("2a1d55")), (0.55, hexa("b0729f")), (1.0, hexa("f2a3c0"))]); nt.links.new(hz.outputs[0], teinte.inputs[0])
    e = node(nt, "ShaderNodeEmission", i1=0.75); nt.links.new(teinte.outputs[0], e.inputs[0])
    m = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(d2, m.inputs[0]); nt.links.new(surface, m.inputs[1]); nt.links.new(e.outputs[0], m.inputs[2])
    return m.outputs[0]


def facade(nt):
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    info = nt.nodes.new("ShaderNodeAttribute"); info.attribute_name = "alea"
    rnd = info.outputs["Fac"]
    sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Position"], sp.inputs[0])
    sn = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sn.inputs[0])
    # une trame de fenêtres propre à chaque immeuble
    pas = calc(nt, "MULTIPLY_ADD", rnd, 0.22, 0.34)  # fenêtres par mètre
    u = calc(nt, "ADD", calc(nt, "ADD", sp.outputs[0], sp.outputs[1]), calc(nt, "MULTIPLY", rnd, 97.0))
    gu = calc(nt, "MULTIPLY", u, pas)
    gv = calc(nt, "MULTIPLY", calc(nt, "SUBTRACT", sp.outputs[2], calc(nt, "MULTIPLY", rnd, 2.0)), 0.31)
    larg = calc(nt, "MULTIPLY_ADD", calc(nt, "FRACT", calc(nt, "MULTIPLY", rnd, 7.3)), 0.25, 0.22)  # marge de chaque côté
    fu, fv = calc(nt, "FRACT", gu), calc(nt, "FRACT", gv)
    masque = calc(nt, "MULTIPLY", calc(nt, "GREATER_THAN", fu, larg), calc(nt, "LESS_THAN", fu, calc(nt, "SUBTRACT", 1.0, larg)))
    masque = calc(nt, "MULTIPLY", masque, calc(nt, "MULTIPLY", calc(nt, "GREATER_THAN", fv, 0.3), calc(nt, "LESS_THAN", fv, 0.78)))
    nz = calc(nt, "ABSOLUTE", sn.outputs[2])
    masque = calc(nt, "MULTIPLY", masque, calc(nt, "LESS_THAN", nz, 0.5))
    cbn = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(calc(nt, "FLOOR", gu), cbn.inputs[0]); nt.links.new(calc(nt, "FLOOR", gv), cbn.inputs[1]); nt.links.new(rnd, cbn.inputs[2])
    wn = nt.nodes.new("ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "3D"; nt.links.new(cbn.outputs[0], wn.inputs[0])
    allume = calc(nt, "GREATER_THAN", wn.outputs["Value"], 0.74)
    sc_ = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(wn.outputs["Color"], sc_.inputs[0])
    teinte = ramp(nt, [(0.0, hexa("ffb05a")), (0.55, hexa("ffd29a")), (0.72, hexa("e8f0ff")), (0.88, hexa("7fb4ff")), (0.96, hexa("ff7ac0"))], "CONSTANT")
    nt.links.new(sc_.outputs[0], teinte.inputs[0])
    # rideau : le haut de certaines fenêtres reste sombre
    rideau = calc(nt, "MULTIPLY", calc(nt, "GREATER_THAN", sc_.outputs[1], 0.6), calc(nt, "GREATER_THAN", fv, 0.62))
    lum = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY_ADD", sc_.outputs[2], 5.0, 1.5), calc(nt, "SUBTRACT", 1.0, calc(nt, "MULTIPLY", rideau, 0.85)))
    fen = node(nt, "ShaderNodeEmission"); nt.links.new(teinte.outputs[0], fen.inputs[0]); nt.links.new(lum, fen.inputs[1])
    vitre = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.08); vitre.inputs["Base Color"].default_value = rgba("05060c")
    # murs : une teinte sombre par immeuble, un bandeau à chaque étage
    mur_c = ramp(nt, [(0.0, hexa("16121f")), (0.35, hexa("231a26")), (0.7, hexa("181c29")), (1.0, hexa("2a2028"))]); nt.links.new(rnd, mur_c.inputs[0])
    dalle = calc(nt, "LESS_THAN", fv, 0.08)
    mur_col = mix_rgb(nt, calc(nt, "MULTIPLY", dalle, 0.6), mur_c.outputs[0], rgba("3a3040"))
    mur = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.85); nt.links.new(mur_col, mur.inputs["Base Color"])
    m1 = nt.nodes.new("ShaderNodeMixShader"); nt.links.new(masque, m1.inputs[0]); nt.links.new(mur.outputs[0], m1.inputs[1]); nt.links.new(vitre.outputs[0], m1.inputs[2])
    m2 = nt.nodes.new("ShaderNodeMixShader"); nt.links.new(calc(nt, "MULTIPLY", masque, allume), m2.inputs[0])
    nt.links.new(m1.outputs[0], m2.inputs[1]); nt.links.new(fen.outputs[0], m2.inputs[2])
    return brume(nt, m2.outputs[0], sp.outputs[2])


def brumeux(couleur, rough=0.8, emit=None, force=0.0):  # une matière simple, prise dans la brume
    def b(nt):
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Position"], sp.inputs[0])
        if emit:
            s = node(nt, "ShaderNodeEmission", i0=(*emit, 1), i1=force).outputs[0]
        else:
            s = principled(couleur, rough)(nt)
        return brume(nt, s, sp.outputs[2])
    return b


VILLE = mat("ville", facade)
CORNICHE = mat("corniche", brumeux(hexa("3b3346"), 0.7))
TOLE = mat("tole", brumeux(hexa("4a4652"), 0.45))
CUVE = mat("cuve", brumeux(hexa("3a2a2c"), 0.8))
PORTE = mat("porte", brumeux(None, emit=hexa("ffc27a"), force=6.0))
ROUGE = mat("balise", emission(hexa("ff2a3a"), 40))
AMPOULE = mat("ampoule", brumeux(None, emit=hexa("ffd08a"), force=25.0))
SOL = -45.0


def toit_encombre(x, y, w, d, top):
    if random.random() < 0.45:  # château d'eau sur pieds
        r = random.uniform(0.9, 1.5)
        cx, cy = x + random.uniform(r + 0.5, w - r - 0.5), y + random.uniform(r + 0.5, d - r - 0.5)
        for a in range(4):
            t = math.pi / 4 + a * math.pi / 2
            l_cylindre(0.08, 1.3, (cx + math.cos(t) * r * 0.75, cy + math.sin(t) * r * 0.75, top + 0.65), TOLE, verts=8)
        l_cylindre(r, 2.4, (cx, cy, top + 2.5), CUVE, verts=24)
        l_cylindre(r * 1.05, 0.8, (cx, cy, top + 4.1), TOLE, verts=24, r2=0.0)
    if random.random() < 0.6:  # cage d'escalier avec sa porte éclairée
        bx, by = x + random.uniform(0.5, max(0.6, w - 3.5)), y + random.uniform(0.5, max(0.6, d - 3.5))
        l_boite(bx, bx + 2.6, by, by + 3, top, top + 2.7, CORNICHE)
        if random.random() < 0.7:
            l_boite(bx + 0.8, bx + 1.7, by - 0.03, by, top + 0.1, top + 2.1, PORTE)
    for _ in range(random.randint(0, 3)):  # climatiseurs
        ax, ay = x + random.uniform(0.5, max(0.6, w - 2)), y + random.uniform(0.5, max(0.6, d - 2))
        l_boite(ax, ax + 1.3, ay, ay + 0.9, top, top + 0.9, TOLE)
    if random.random() < 0.12:  # une guirlande d'ampoules sur le toit
        for i in range(9):
            l_sphere(0.12, (x + 1 + i * (w - 2) / 8, y + 1.2, top + 2.0 - 0.5 * math.sin(i / 8 * math.pi)), AMPOULE)


def immeuble(x, y, w, d, top, detail):
    l_boite(x, x + w, y, y + d, SOL, top, VILLE, random.random())
    if not detail:
        return
    l_boite(x - 0.2, x + w + 0.2, y - 0.2, y + d + 0.2, top, top + 0.5, CORNICHE)  # corniche qui accroche la lumière
    if random.random() < 0.3 and w > 8 and d > 8:  # étage en retrait
        m = random.uniform(0.18, 0.3)
        h2 = random.uniform(3, 8)
        l_boite(x + w * m, x + w * (1 - m), y + d * m, y + d * (1 - m), top, top + h2, VILLE, random.random())
        l_boite(x + w * m - 0.15, x + w * (1 - m) + 0.15, y + d * m - 0.15, y + d * (1 - m) + 0.15, top + h2, top + h2 + 0.4, CORNICHE)
        top += h2 + 0.4
    else:
        top += 0.5
    toit_encombre(x, y, w, d, top)
    if top > -12 and random.random() < 0.5:  # antenne et balise rouge
        l_cylindre(0.06, 5, (x + w / 2, y + d / 2, top + 2.5), TOLE, verts=8)
        l_sphere(0.25, (x + w / 2, y + d / 2, top + 5.1), ROUGE)


for _ in range(900):
    y = random.uniform(14, 430)
    x = random.uniform(-1, 1) * (60 + y * 1.2)
    w, d = random.uniform(6, 16), random.uniform(6, 16)
    top = random.uniform(-36, -12) if y < 120 else random.uniform(-30, -4) if y < 260 else random.uniform(-24, 18)
    immeuble(x, y, w, d, top, y < 130)
for _ in range(1500):  # la ville tout autour, pour les angles qui ne regardent pas droit devant
    a, r = random.uniform(0, 2 * math.pi), 18 + 640 * random.random() ** 1.4
    x, y = r * math.cos(a), r * math.sin(a)
    if y > 14 and abs(x) < 60 + y * 1.2:
        continue
    top = random.uniform(-36, -10) if r < 120 else random.uniform(-30, 0) if r < 320 else random.uniform(-20, 26)
    immeuble(x, y, random.uniform(6, 16), random.uniform(6, 16), top, r < 110)
for x, y, h in ((-120, 360, 48), (-60, 400, 36), (70, 380, 44), (130, 340, 30), (25, 420, 40), (-170, 300, 26)):  # tours au loin
    immeuble(x, y, 14, 14, h, False)
    l_cylindre(0.3, 10, (x + 7, y + 7, h + 5), TOLE, verts=8)
    l_sphere(0.7, (x + 7, y + 7, h + 10.2), ROUGE)
# la tour de télévision, au fond à gauche
l_cylindre(3.2, 140, (-95, 470, SOL + 70), CORNICHE, verts=32)
l_sphere(9, (-95, 470, SOL + 118), CORNICHE, sz=0.7)
l_cylindre(0.8, 40, (-95, 470, SOL + 145), TOLE, verts=8)
l_sphere(1.0, (-95, 470, SOL + 165.5), ROUGE)
# les rues, tout en bas : la lueur orangée des réverbères qui remonte entre les immeubles
bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, SOL + 0.05))
link(bpy.context.object).data.materials.append(mat("rues", brumeux(None, emit=hexa("ff9a4a"), force=1.6)))

fin_lots()


# --- Notre toit : dalle mouillée, muret et margelle en béton, deux antennes pour la guirlande -----------------------
def beton(nt, clair=False):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = node(nt, "ShaderNodeTexNoise", Scale=4.0, Detail=12.0); nt.links.new(tc.outputs["Object"], nz.inputs[0])
    tache = node(nt, "ShaderNodeTexNoise", Scale=0.8, Detail=4.0); nt.links.new(tc.outputs["Object"], tache.inputs[0])
    col = ramp(nt, [(0.3, hexa("2b2830" if not clair else "3f3a46")), (0.7, hexa("45414d" if not clair else "5f5868"))]); nt.links.new(nz.outputs[0], col.inputs[0])
    sale = mix_rgb(nt, calc(nt, "MULTIPLY", tache.outputs[0], 0.6), col.outputs[0], rgba("1c1a20"), "MULTIPLY")
    bump = node(nt, "ShaderNodeBump", Strength=0.35); nt.links.new(nz.outputs[0], bump.inputs["Height"])
    fl = node(nt, "ShaderNodeTexNoise", Scale=0.5 if not clair else 1.6, Detail=5.0); nt.links.new(tc.outputs["Object"], fl.inputs[0])
    flaque = ramp(nt, [(0.52, (1, 1, 1)), (0.57, (0, 0, 0))]); nt.links.new(fl.outputs[0], flaque.inputs[0])
    rugo = node(nt, "ShaderNodeMapRange", i3=0.04, i4=0.8); nt.links.new(flaque.outputs[0], rugo.inputs[0])
    fonce = mix_rgb(nt, flaque.outputs[0], rgba("0e0d12"), sale)
    p = node(nt, "ShaderNodeBsdfPrincipled")
    nt.links.new(fonce, p.inputs["Base Color"]); nt.links.new(rugo.outputs[0], p.inputs["Roughness"])
    nt.links.new(bump.outputs[0], p.inputs["Normal"])
    return p.outputs[0]


TOIT = mat("toit", beton)
MARGELLE = mat("margelle", lambda nt: beton(nt, True))
METAL = mat("metal", principled(hexa("7a7884"), 0.3, Metallic=1.0))
boite(-12, 12, -10, 2.75, SOL, 0, TOIT)
boite(-12, 12, 2.75, 3.15, SOL, 0.55, TOIT)
boite(-12.2, 12.2, 2.68, 3.22, 0.55, 0.62, MARGELLE, biseau=0.015)


def antenne(x, y, h, base=0.0):
    cylindre(0.025, h - base, (x, y, (h + base) / 2), METAL, verts=12)
    for i, l in enumerate((1.3, 1.0, 0.75)):
        cylindre(0.012, l, (x, y, h - 0.15 - i * 0.22), METAL, rot=(0, math.pi / 2, 0.3), verts=8)
    return Vector((x, y, h - 0.1))


A1, A2 = antenne(-2.2, 2.95, 2.5, base=0.62), antenne(4.4, 2.95, 2.8, base=0.62)

# --- Le personnage : corps modelé (squelette + peau lissée), sweat oversize, cargo, baskets, casque, capuche ---------


J = {  # articulation : (position par rapport à l'assise, rayon ou (largeur, épaisseur))
    # le sweat (avec la tête et les mains) : il part de l'ourlet, au-dessus des hanches
    "ourlet": ((0, 0.01, 0.19), 0.152), "taille": ((0, 0.01, 0.33), 0.152), "poitrine": ((0, 0.06, 0.52), 0.178),
    "cou": ((0, 0.11, 0.67), 0.06), "tete": ((0, 0.17, 0.79), 0.095),
    # bras gauche : le coude posé sur le genou relevé, l'avant-bras qui pend devant le tibia
    "epaule_g": ((-0.2, 0.05, 0.6), 0.068), "coude_g": ((-0.28, 0.33, 0.52), 0.058), "poignet_g": ((-0.289, 0.4, 0.364), 0.052),
    "bout_g": ((-0.291, 0.441, 0.332), 0.048), "main_g": ((-0.2935, 0.4655, 0.287), 0.04),
    # bras droit : le coude contre les côtes, l'avant-bras qui remonte vers le téléphone
    "epaule_d": ((0.2, 0.05, 0.6), 0.068), "coude_d": ((0.22, 0.19, 0.37), 0.058), "poignet_d": ((0.142, 0.304, 0.448), 0.052),
    "bout_d": ((0.113, 0.346, 0.477), 0.048), "main_d": ((0.09, 0.38, 0.5), 0.04),
    # le pantalon : du bassin (caché sous le sweat) aux chevilles
    "bassin": ((0, 0, 0.14), 0.145),
    "hanche_g": ((-0.1, 0, 0.1), 0.098), "genou_g": ((-0.3, 0.28, 0.42), 0.08), "cheville_g": ((-0.44, 0.06, 0.12), 0.068),
    "hanche_d": ((0.1, 0.02, 0.1), 0.098), "genou_d": ((0.13, 0.43, 0.07), 0.08), "cheville_d": ((0.13, 0.49, -0.33), 0.068),
}
HAUT = [("ourlet", "taille", "sweat"), ("taille", "poitrine", "sweat"), ("poitrine", "cou", "sweat"), ("cou", "tete", "sweat"),
        ("poitrine", "epaule_g", "sweat"), ("epaule_g", "coude_g", "sweat"), ("coude_g", "poignet_g", "sweat"), ("poignet_g", "bout_g", "sweat"), ("bout_g", "main_g", "sweat"),
        ("poitrine", "epaule_d", "sweat"), ("epaule_d", "coude_d", "sweat"), ("coude_d", "poignet_d", "sweat"), ("poignet_d", "bout_d", "sweat"), ("bout_d", "main_d", "sweat")]
BAS = [("bassin", "hanche_g", "cargo"), ("hanche_g", "genou_g", "cargo"), ("genou_g", "cheville_g", "cargo"),
       ("bassin", "hanche_d", "cargo"), ("hanche_d", "genou_d", "cargo"), ("genou_d", "cheville_d", "cargo")]


def tissu(couleur, fil, coeur=False):  # tissu : velours du sweat ou toile du cargo, grain fin ; le sweat porte un cœur brodé dans le dos
    def b(nt):
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        tc = nt.nodes.new("ShaderNodeTexCoord")
        grain = node(nt, "ShaderNodeTexNoise", Scale=fil, Detail=4.0); nt.links.new(tc.outputs["Object"], grain.inputs[0])
        nuance = node(nt, "ShaderNodeTexNoise", Scale=6.0, Detail=3.0); nt.links.new(tc.outputs["Object"], nuance.inputs[0])
        col = mix_rgb(nt, calc(nt, "MULTIPLY", nuance.outputs[0], 0.35), rgba(couleur), rgba("000000"), "MULTIPLY")
        col = mix_rgb(nt, 0.5, col, rgba(couleur))
        hauteur = grain.outputs[0]
        if coeur:
            sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Position"], sp.inputs[0])
            sn = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sn.inputs[0])
            dos = calc(nt, "LESS_THAN", sn.outputs[1], -0.45)

            def forme(echelle):  # (u² + v² − 1)³ − u² v³ < 0 : l'intérieur d'un cœur
                u = calc(nt, "DIVIDE", calc(nt, "SUBTRACT", sp.outputs[0], S.x), echelle)
                v = calc(nt, "DIVIDE", calc(nt, "SUBTRACT", sp.outputs[2], S.z + 0.4), echelle)
                u2, v2 = calc(nt, "MULTIPLY", u, u), calc(nt, "MULTIPLY", v, v)
                a = calc(nt, "SUBTRACT", calc(nt, "ADD", u2, v2), 1.0)
                f = calc(nt, "SUBTRACT", calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", a, a), a), calc(nt, "MULTIPLY", u2, calc(nt, "MULTIPLY", v2, v)))
                return calc(nt, "MULTIPLY", calc(nt, "LESS_THAN", f, 0.0), dos)
            dedans, bord = forme(0.05), forme(0.058)
            col = mix_rgb(nt, bord, col, rgba("fff2f8"))
            col = mix_rgb(nt, dedans, col, rgba("ff5fae"))
            hauteur = calc(nt, "ADD", calc(nt, "MULTIPLY", grain.outputs[0], 0.4), calc(nt, "MULTIPLY", bord, 0.6))
        bump = node(nt, "ShaderNodeBump", Strength=0.25, Distance=0.002); nt.links.new(hauteur, bump.inputs["Height"])
        p = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.9)
        p.inputs["Sheen Weight"].default_value = 1.0
        p.inputs["Sheen Roughness"].default_value = 0.35
        p.inputs["Sheen Tint"].default_value = rgba("ffd0ec")
        nt.links.new(col, p.inputs["Base Color"]); nt.links.new(bump.outputs[0], p.inputs["Normal"])
        return p.outputs[0]
    return b


def cotes(couleur):  # bord-côte des poignets et du bas du sweat
    def b(nt):
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
        ang = calc(nt, "ARCTAN2", sp.outputs[1], sp.outputs[0])
        rayure = calc(nt, "ABSOLUTE", calc(nt, "SINE", calc(nt, "MULTIPLY", ang, 34.0)))
        bump = node(nt, "ShaderNodeBump", Strength=0.6, Distance=0.004); nt.links.new(rayure, bump.inputs["Height"])
        p = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.9)
        p.inputs["Base Color"].default_value = rgba(couleur)
        p.inputs["Sheen Weight"].default_value = 1.0
        p.inputs["Sheen Tint"].default_value = rgba("ffd0ec")
        nt.links.new(bump.outputs[0], p.inputs["Normal"])
        return p.outputs[0]
    return b


VIOLET, VIOLET_F = "3a3346", "2e2839"
MATS = {
    "sweat": mat("sweat", tissu(VIOLET, 900)),
    "cargo": mat("cargo", tissu("24252e", 500)),
    "peau": mat("peau", principled(hexa("c08a6a"), 0.5, **{"Subsurface Weight": 0.3, "Subsurface Radius": (0.02, 0.008, 0.005)})),
}
COTES = mat("cotes", cotes(VIOLET_F))
DOUBLURE = mat("doublure", principled(hexa("2b1f4a"), 0.9))

plis = bpy.data.textures.new("plis", "CLOUDS"); plis.noise_scale = 0.05; plis.noise_depth = 3


def dist_seg(p, a, b):
    q, t = intersect_point_line(p, a, b)
    q = a if t < 0 else b if t > 1 else q
    return (p - q).length


def rayon(r): return (r[0] + r[1]) / 2 if isinstance(r, tuple) else r


GONFLE = 1 / 0.7605  # rayon visible d'une métaballe (raideur 8, seuil 0,6) : 0,76 fois son rayon nominal ; plus raide, elle déborde
# moins sur ses voisines (avec une raideur de 2, le torse faisait gonfler les bras)


def squelette(nom, liens, racine, regles=()):  # un vêtement en métaballes (formes de tissu souples), puis des plis
    mb = bpy.data.metaballs.new(nom)
    mb.resolution, mb.render_resolution, mb.threshold = 0.008, 0.008, 0.6
    o = bpy.data.objects.new(nom, mb)
    FOND.objects.link(o)
    for a, b, _ in liens:
        pa, pb = P(*J[a][0]), P(*J[b][0])
        ra, rb = rayon(J[a][1]), rayon(J[b][1])
        n = 3
        for k in range(n):
            q0, q1 = pa.lerp(pb, k / n), pa.lerp(pb, (k + 1) / n)
            el = mb.elements.new()
            el.type, el.stiffness = "CAPSULE", 8.0
            el.co = (q0 + q1) / 2
            el.size_x = max((q1 - q0).length / 2, 0.001)
            el.radius = (ra + (rb - ra) * (k + 0.5) / n) * GONFLE * 0.97  # les jointures gonflent un peu, comme du tissu froncé
            el.rotation = (q1 - q0).to_track_quat("X", "Z")
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.view_layer.objects.active
    for m in MATS.values(): o.data.materials.append(m)
    segs = [(P(*J[a][0]), P(*J[b][0]), list(MATS).index(t)) for a, b, t in liens]
    me = o.data
    for v in me.vertices:  # les plis : anneaux froncés près des articulations, un peu de travers, et des bosses douces
        p, nrm = v.co.copy(), v.normal.copy()
        d = 0.004 * noise.noise(p * 9.0)
        for centre, axe_a, axe_b, portee, ampleur, pas in regles:
            c = P(*J[centre][0])
            dj = (p - c).length
            if dj >= portee: continue
            a, b = P(*J[axe_a][0]), P(*J[axe_b][0])
            ax = (b - a).normalized()
            s_ = (p - c).dot(ax)
            perp = (p - c) - ax * s_
            ref = ax.cross(Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))).normalized()
            ang = math.atan2(perp.dot(ax.cross(ref)), perp.dot(ref))
            w = (1 - dj / portee) ** 2
            d += ampleur * w * math.sin(s_ / pas * 2 * math.pi + 0.9 * ang + 2.5 * noise.noise(p * 5.0))
        v.co = p + nrm * d
    for poly in me.polygons:
        poly.material_index = min(segs, key=lambda s: dist_seg(poly.center, s[0], s[1]))[2]
        poly.use_smooth = True
    return o


corps = squelette("sweat", HAUT, "ourlet", (
    ("coude_g", "epaule_g", "poignet_g", 0.15, 0.009, 0.04), ("coude_d", "epaule_d", "poignet_d", 0.15, 0.009, 0.04),
    ("bout_g", "coude_g", "main_g", 0.11, 0.008, 0.03), ("bout_d", "coude_d", "main_d", 0.11, 0.008, 0.03),
    ("taille", "ourlet", "poitrine", 0.2, 0.007, 0.05), ("epaule_g", "poitrine", "coude_g", 0.12, 0.006, 0.045),
    ("epaule_d", "poitrine", "coude_d", 0.12, 0.006, 0.045)))
pantalon = squelette("pantalon", BAS, "bassin", (
    ("genou_g", "hanche_g", "cheville_g", 0.17, 0.01, 0.045), ("genou_d", "hanche_d", "cheville_d", 0.17, 0.01, 0.045),
    ("cheville_g", "genou_g", "cheville_g", 0.14, 0.009, 0.032), ("cheville_d", "genou_d", "cheville_d", 0.14, 0.009, 0.032),
    ("hanche_g", "bassin", "genou_g", 0.13, 0.007, 0.05), ("hanche_d", "bassin", "genou_d", 0.13, 0.007, 0.05)))


def anneau(centre, axe, r, epais, materiau, ecrase=1.0, haut=1.0):  # bord-côte : un tore autour d'un membre
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=r, minor_radius=epais, location=centre)
    o = link(bpy.context.object)
    o.rotation_euler = Vector(axe).to_track_quat("Z", "Y").to_euler()
    o.scale = (1, ecrase, haut)
    o.data.materials.append(materiau)
    bpy.ops.object.shade_smooth()
    return o


def vers(a, b): return (P(*J[b][0]) - P(*J[a][0])).normalized()


anneau(P(0, 0.01, 0.2), (0, 0.05, 1), 0.14, 0.016, COTES, 0.92, 2.2)  # bas du sweat
for g in ("g", "d"):  # poignets : les manches avalent les mains
    anneau(P(*J["main_" + g][0]), vers("bout_" + g, "main_" + g), 0.04, 0.016, COTES, 1.0, 1.6)
CARGO = MATS["cargo"]
for g in ("g", "d"):  # revers du pantalon sur la basket
    anneau(P(*J["cheville_" + g][0]) + vers("cheville_" + g, "genou_" + g) * 0.02, vers("genou_" + g, "cheville_" + g), 0.062, 0.013, CARGO, 1.0, 1.6)


def poche(a, b, cote, t=0.5, taille=(0.12, 0.14)):  # poche plaquée sur la cuisse, posée sur la surface par un rétrécissement
    pa, pb = P(*J[a][0]), P(*J[b][0])
    axe = (pb - pa).normalized()
    centre = pa.lerp(pb, t) + Vector(cote).normalized() * 0.2
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=12, y_segments=12, size=0.5)
    m = bpy.data.meshes.new("poche"); bm.to_mesh(m); bm.free()
    o = link(bpy.data.objects.new("poche", m))
    FOND.objects.link(o) if o.name not in FOND.objects else None
    z = -Vector(cote).normalized()
    x = axe.cross(z).normalized()
    y = z.cross(x)
    o.matrix_world = Matrix.Translation(centre) @ Matrix((x * taille[0], y * taille[1], z)).transposed().to_4x4()
    sw = o.modifiers.new("pose", "SHRINKWRAP"); sw.target, sw.wrap_method, sw.offset = pantalon, "NEAREST_SURFACEPOINT", 0.004
    so = o.modifiers.new("epaisseur", "SOLIDIFY"); so.thickness, so.offset = 0.006, 1
    b = o.modifiers.new("biseau", "BEVEL"); b.width, b.segments = 0.002, 2
    o.data.materials.append(CARGO)
    return o


# pas de poche plaquée : sur le pantalon en métaballes, son bord dessinait des dents de scie

# L'écharpe rose, comme sur la pochette : un tour autour du cou, par-dessus la capuche, et deux pans qui flottent au vent.
ECHARPE = mat("echarpe", tissu("ff4fa3", 700))
tour = anneau(P(0, 0.09, 0.665), (0, 0.4, 1), 0.185, 0.058, ECHARPE, 1.0, 1.1)
tour.modifiers.new("plis", "DISPLACE").texture = plis
tour.modifiers["plis"].strength = 0.025


PANS = []
CLAQUE = 8  # battements de l'écharpe par boucle (1 par seconde)


def forme_pan(depart, longueur, largeur, phase, ampleur, nu=60, nv=6):
    cote = VENT.cross(Vector((0, 0, 1))).normalized()
    haut = cote.cross(VENT).normalized()
    pts = []
    for i in range(nu + 1):
        u = i / nu
        tombe = max(0.0, 0.25 - u) * 0.6  # le pan part vers le bas, puis le vent le relève
        c = depart + VENT * (u * longueur) + haut * (ampleur * u * math.sin(u * 8 + phase) - tombe * u * 3) \
            + cote * (ampleur * 0.5 * u * math.sin(u * 5 + phase + 1.3))
        tw = 0.6 * math.sin(u * 4.5 + phase)
        axe = haut * math.cos(tw) + cote * math.sin(tw)
        w = largeur * (1 - 0.2 * u)
        pts.append([c + axe * (w * (j / nv - 0.5)) for j in range(nv + 1)])
    return pts


def pan(depart, longueur, largeur, phase, ampleur):
    bm = bmesh.new()
    nu, nv = 60, 6
    rangs = [[bm.verts.new(p) for p in rang] for rang in forme_pan(depart, longueur, largeur, phase, ampleur)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((rangs[i][j], rangs[i + 1][j], rangs[i + 1][j + 1], rangs[i][j + 1]))
    m = bpy.data.meshes.new("pan"); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new("pan", m)
    FOND.objects.link(o)
    so = o.modifiers.new("epaisseur", "SOLIDIFY"); so.thickness = 0.007
    o.modifiers.new("lisse", "SUBSURF").levels = 2
    o.data.materials.append(ECHARPE)
    for f in o.data.polygons: f.use_smooth = True
    PANS.append((m, (depart, longueur, largeur, phase, ampleur)))


def vent_dans_echarpe(scene, *_):  # à chaque image du film : la phase recule, l'onde court vers le bout du pan
    u = (scene.frame_current - 1) / IMAGES
    for m, (depart, longueur, largeur, phase, ampleur) in PANS:
        pts = [p for rang in forme_pan(depart, longueur, largeur, phase - 2 * math.pi * CLAQUE * u, ampleur) for p in rang]
        m.vertices.foreach_set("co", [x for p in pts for x in p])
        m.update()


pan(P(-0.17, -0.02, 0.66), 0.95, 0.15, 0.0, 0.11)
pan(P(-0.15, 0.02, 0.64), 0.62, 0.13, 2.1, 0.08)

# La tête : un repère penché vers le téléphone, où l'on pose la capuche, les cheveux et le visage.
H = P(*J["tete"][0])
regard = Vector((0, 0.23, -0.2)).normalized()
TETE = bpy.data.objects.new("tete", None)
FOND.objects.link(TETE)
TETE.location = H
TETE.rotation_euler = (math.atan2(regard.z, regard.y), 0, 0)


def sur_tete(o):
    o.parent = TETE
    return o


bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=40, radius=1.0)
for co, no in (((0, 0.4, 0), Vector((0, 1, 0.35)).normalized()), ((0, 0, -0.86), (0, 0, -1))):  # coupes nettes : visage et cou
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
for v in bm.verts:
    x, y, z = v.co
    if y < 0 and z > -0.2: y *= 1.0 + 0.22 * (z + 0.2)  # l'arrière s'allonge
    if y < -0.45 and z > 0.2: z += 0.18 * (-y - 0.45); y -= 0.06 * (z - 0.2)  # la petite pointe
    if z < -0.3:  # le bas s'évase sur les épaules
        k = -z - 0.3
        x *= 1 + 1.4 * k; y *= 1 + 0.5 * k; z -= 0.3 * k
    v.co = (x * 0.15, y * 0.165, z * 0.165)
m = bpy.data.meshes.new("capuche"); bm.to_mesh(m); bm.free()
capuche = sur_tete(link(bpy.data.objects.new("capuche", m)))
FOND.objects.link(capuche) if capuche.name not in FOND.objects else None
so = capuche.modifiers.new("epaisseur", "SOLIDIFY"); so.thickness, so.offset, so.material_offset = 0.018, -1, 1
capuche.modifiers.new("lisse", "SUBSURF").levels = 2
dc = capuche.modifiers.new("plis", "DISPLACE"); dc.texture, dc.strength = plis, 0.005
capuche.data.materials.append(MATS["sweat"]); capuche.data.materials.append(DOUBLURE)
for p in capuche.data.polygons: p.use_smooth = True

CHEVEUX = mat("cheveux", principled(hexa("1a1311"), 0.65))
sur_tete(sphere(0.095, (0, -0.025, 0.03), CHEVEUX, scale=(1.02, 1.0, 1.0)))  # la tête, cheveux sombres sous la capuche
sur_tete(sphere(0.07, (0, 0.04, -0.035), MATS["peau"], scale=(0.95, 1.12, 1.05)))  # le visage, en retrait sous les cheveux
sur_tete(sphere(0.016, (0, 0.113, -0.04), MATS["peau"], scale=(0.8, 1.1, 1.0)))  # le nez
sur_tete(sphere(0.03, (0, 0.085, -0.09), MATS["peau"], scale=(1.0, 0.9, 0.8)))  # le menton
for sx in (-1, 1):  # yeux baissés vers l'écran (paupières), sourcils
    sur_tete(sphere(0.008, (sx * 0.025, 0.106, -0.012), CHEVEUX, scale=(1.7, 0.5, 0.45)))
    sur_tete(sphere(0.009, (sx * 0.027, 0.103, 0.006), CHEVEUX, scale=(1.9, 0.55, 0.5)))

# Les mains : poignet, paume, quatre doigts de trois phalanges et un pouce, en métaballes fines, pliés aux jointures
def main_de(nom, W, d, n, cote, plis, plis_pouce, echelle=1.15):  # W poignet, d vers les doigts, n côté paume, cote vers le pouce
    mb = bpy.data.metaballs.new(nom)
    mb.resolution, mb.render_resolution, mb.threshold = 0.0025, 0.0025, 0.6
    o = bpy.data.objects.new(nom, mb)
    FOND.objects.link(o)

    def os_(a, b, r):
        el = mb.elements.new()
        el.type, el.stiffness = "CAPSULE", 8.0
        el.co, el.size_x, el.radius = (a + b) / 2, max((b - a).length / 2, 0.0005), r * GONFLE
        el.rotation = (b - a).to_track_quat("X", "Z")

    def plie(v, angle):  # tourne v vers le côté paume
        q = (n - v * v.dot(n)).normalized()
        return (v * math.cos(math.radians(angle)) + q * math.sin(math.radians(angle))).normalized()

    os_(W - d * 0.03, W + d * 0.012, 0.02)  # le poignet, qui rentre dans la manche
    for k in (-1, 1):
        os_(W + d * 0.014 + cote * 0.009 * k, W + d * 0.07 + cote * 0.012 * k, 0.016)  # la paume
    for decal, lg, r in ((0.0195, 1.0, 0.0102), (0.0065, 1.07, 0.0105), (-0.0065, 1.0, 0.01), (-0.0185, 0.82, 0.009)):
        a = W + d * (0.078 - (0.006 if decal < -0.015 else 0)) + cote * decal
        v = (d + cote * decal * 0.25).normalized()  # doigts serrés, à peine en éventail
        for j, (long, fin) in enumerate(((0.038, 1.0), (0.024, 0.93), (0.019, 0.88))):
            v = plie(v, plis[j])
            b = a + v * long * lg
            os_(a, b, r * fin)
            a = b
    a = W + d * 0.016 + cote * 0.016 + n * 0.009
    v = (d * 0.95 + cote * 0.14 + n * 0.26).normalized()  # le pouce longe la main, sans partir à l'horizontale
    for j, (long, r) in enumerate(((0.032, 0.0128), (0.028, 0.0115), (0.021, 0.0104))):
        v = plie(v, plis_pouce[j])
        b = a + v * long
        os_(a, b, r)
        a = b
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.view_layer.objects.active
    for v in o.data.vertices: v.co = W + (v.co - W) * echelle
    o.data.materials.append(MATS["peau"])
    for poly in o.data.polygons: poly.use_smooth = True
    return o


def orth(v, d): return (v - d * v.dot(d)).normalized()


d_g = Vector((-0.03, 0.3, -0.95)).normalized()  # main gauche : pend devant le tibia, paume vers la jambe, doigts un peu repliés
main_de("main_g", P(*J["main_g"][0]), d_g, orth(Vector((1, -0.3, 0)), d_g), orth(Vector((0, 1, 0)), d_g), (18, 26, 18), (8, 15, 12))

# Le téléphone, coque rose, écran tourné vers le visage : sa lumière froide éclaire le nez, les mains, l'intérieur de la capuche.
# Il repose dans la main droite : paume contre le dos de la coque, doigts à plat derrière, pouce sur le bord.
rot_tel = (math.atan2(regard.z, regard.y), 0, 0.12)
R_TEL = Euler(rot_tel).to_matrix()
W_D, HAUT_T, DOS_T = P(*J["main_d"][0]), R_TEL @ Vector((0, 0, 1)), R_TEL @ Vector((0, 1, 0))
tel = W_D + HAUT_T * 0.072 - DOS_T * 0.021
main_de("main_d", W_D, HAUT_T, -DOS_T, R_TEL @ Vector((1, 0, 0)), (6, 10, 28), (10, 35, 25))
bpy.ops.mesh.primitive_cube_add(size=1, location=tel, rotation=rot_tel, scale=(0.074, 0.009, 0.152))
o = link(bpy.context.object); o.data.materials.append(mat("coque", principled(hexa("ffb3d9"), 0.35)))
b = o.modifiers.new("biseau", "BEVEL"); b.width, b.segments, b.affect = 0.006, 3, "EDGES"
bpy.ops.object.transform_apply(scale=True)
ecran = Matrix.Translation(tel) @ Euler(rot_tel).to_matrix().to_4x4() @ Matrix.Translation((0, -0.0052, 0))
bpy.ops.mesh.primitive_plane_add(size=1)
o = link(bpy.context.object)
o.matrix_world = ecran @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Diagonal((0.064, 0.14, 1, 1))
o.data.materials.append(mat("ecran", emission(hexa("dcecff"), 14)))
lampe("POINT", (ecran @ Vector((0, -0.05, 0))), 6, hexa("bcd8ff"), 0.03)


def basket(ch, orteil):  # basket montante : tige blanche modelée, talon rose, laçage gris, semelle crème épaisse
    a = P(*J[ch][0])
    fwd = Vector(orteil).normalized()
    up = Vector((0, 0, 1)) if abs(fwd.z) < 0.5 else Vector((0, -1, 0))
    up = (up - fwd * fwd.dot(up)).normalized()
    side = fwd.cross(up)
    base = Matrix.Translation(a) @ Matrix((side, fwd, up)).transposed().to_4x4()
    pts = [((0, 0, 0), (0.058, 0.05)), ((0, -0.035, -0.07), (0.052, 0.042)), ((0, 0.07, -0.07), (0.056, 0.042)), ((0, 0.165, -0.082), (0.047, 0.03))]
    me = bpy.data.meshes.new("tige")
    me.from_pydata([p for p, _ in pts], [(0, 2), (1, 2), (2, 3)], [])
    o = bpy.data.objects.new("tige", me)
    FOND.objects.link(o)
    o.matrix_world = base
    o.modifiers.new("peau", "SKIN")
    for i, (_, r) in enumerate(pts):
        me.skin_vertices[0].data[i].radius = r
        me.skin_vertices[0].data[i].use_root = i == 2
    o.modifiers.new("lisse", "SUBSURF").levels = 3
    o.data.materials.append(TIGE)
    for p in o.data.polygons: p.use_smooth = True
    bm = bmesh.new()
    contour = []
    for i in range(48):
        t = 2 * math.pi * i / 48
        c, sn = math.cos(t), math.sin(t)
        larg = 0.054 if sn > 0 else 0.047  # l'avant plus large que le talon
        contour.append(bm.verts.new((larg * math.copysign(abs(c) ** 0.55, c), 0.126 * math.copysign(abs(sn) ** 0.8, sn), -0.018)))
    f = bm.faces.new(contour)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, 0.036))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    m = bpy.data.meshes.new("semelle"); bm.to_mesh(m); bm.free()
    so = bpy.data.objects.new("semelle", m)
    FOND.objects.link(so)
    so.matrix_world = base @ Matrix.Translation((0, 0.07, -0.118))
    bv = so.modifiers.new("arrondi", "BEVEL"); bv.width, bv.segments, bv.limit_method = 0.008, 3, "ANGLE"
    so.data.materials.append(SEMELLE)
    for p in so.data.polygons: p.use_smooth = True


def tige(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
    talon = calc(nt, "LESS_THAN", sp.outputs[1], -0.03)
    lacets = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", calc(nt, "GREATER_THAN", sp.outputs[1], 0.0), calc(nt, "LESS_THAN", sp.outputs[1], 0.11)),
                  calc(nt, "MULTIPLY", calc(nt, "LESS_THAN", calc(nt, "ABSOLUTE", sp.outputs[0]), 0.02), calc(nt, "GREATER_THAN", sp.outputs[2], -0.045)))
    rayure = calc(nt, "GREATER_THAN", calc(nt, "SINE", calc(nt, "MULTIPLY", sp.outputs[1], 160.0)), 0.2)
    col = mix_rgb(nt, talon, rgba("f3f0ea"), rgba("ff6fbf"))
    col = mix_rgb(nt, calc(nt, "MULTIPLY", lacets, rayure), col, rgba("8d8a94"))
    bump = node(nt, "ShaderNodeBump", Strength=0.5, Distance=0.002); nt.links.new(calc(nt, "MULTIPLY", lacets, rayure), bump.inputs["Height"])
    p = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.45)
    nt.links.new(col, p.inputs["Base Color"]); nt.links.new(bump.outputs[0], p.inputs["Normal"])
    return p.outputs[0]


TIGE = mat("tige", tige)
SEMELLE = mat("semelle", principled(hexa("efe4cf"), 0.6))
basket("cheville_g", (-1, 0.15, 0))
basket("cheville_d", (0, 1, -0.25))

# --- Sur la margelle, à côté : un carnet de textes ouvert, un stylo, une lanterne ----------------------------------
def page(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sp.inputs[0])
    onde = calc(nt, "SINE", calc(nt, "MULTIPLY", sp.outputs[1], 150.0))
    ligne = calc(nt, "GREATER_THAN", onde, 0.97)
    ecrit = node(nt, "ShaderNodeTexNoise", Scale=60.0, Detail=2.0); nt.links.new(tc.outputs["Object"], ecrit.inputs[0])
    mots = calc(nt, "MULTIPLY", calc(nt, "MULTIPLY", calc(nt, "GREATER_THAN", onde, 0.35), calc(nt, "LESS_THAN", onde, 0.8)),
                calc(nt, "GREATER_THAN", ecrit.outputs[0], 0.55))
    col = mix_rgb(nt, calc(nt, "MULTIPLY", ligne, 0.6), rgba("f4efe6"), rgba("9fb6e0"))
    col = mix_rgb(nt, calc(nt, "MULTIPLY", mots, calc(nt, "LESS_THAN", sp.outputs[0], 0.4)), col, rgba("3d3868"))
    p = node(nt, "ShaderNodeBsdfPrincipled", Roughness=0.8); nt.links.new(col, p.inputs["Base Color"])
    return p.outputs[0]


PAGE = mat("page", page)
COUV = mat("couverture", principled(hexa("1f1a2e"), 0.6))
carnet = bpy.data.objects.new("carnet", None)
FOND.objects.link(carnet)
carnet.location, carnet.rotation_euler = P(-0.9, -0.04, 0.0), (0, 0, math.radians(14))
for sx in (-1, 1):
    o = boite(-0.002, 0.15, -0.105, 0.105, 0.0, 0.012, COUV); o.parent = carnet
    o.location.x, o.rotation_euler = (o.location.x if sx > 0 else -o.location.x), (0, sx * math.radians(-4), 0)
    p = boite(0.004, 0.142, -0.098, 0.098, 0.012, 0.02, PAGE); p.parent = carnet
    p.location.x, p.rotation_euler = (p.location.x if sx > 0 else -p.location.x), (0, sx * math.radians(-4), 0)
o = cylindre(0.0045, 0.14, (0.05, 0.0, 0.032), mat("stylo", principled(hexa("ff6fbf"), 0.3)), rot=(math.pi / 2, 0, 0.5), verts=12)
o.parent = carnet

VERRE = mat("verre", principled((1, 1, 1), 0.05, **{"Transmission Weight": 1.0, "IOR": 1.45}))
lant = P(-1.28, 0.0, 0.0)
cylindre(0.062, 0.02, lant + Vector((0, 0, 0.01)), METAL)
cylindre(0.056, 0.15, lant + Vector((0, 0, 0.095)), VERRE)
bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.066, radius2=0.02, depth=0.045, location=lant + Vector((0, 0, 0.192)))
link(bpy.context.object).data.materials.append(METAL)
bpy.ops.mesh.primitive_torus_add(major_radius=0.05, minor_radius=0.004, location=lant + Vector((0, 0, 0.215)), rotation=(math.pi / 2, 0, 0.6))
link(bpy.context.object).data.materials.append(METAL)
cylindre(0.018, 0.05, lant + Vector((0, 0, 0.045)), mat("bougie", principled(hexa("f7efe2"), 0.5, **{"Subsurface Weight": 0.6})))
sphere(0.008, lant + Vector((0, 0, 0.083)), mat("flamme", emission(hexa("ff9a2e"), 30)), scale=(0.8, 0.8, 2.4))
lampe("POINT", lant + Vector((0, 0, 0.09)), 9, hexa("ff9a3c"), 0.015)

# --- Lumières : l'aube en contre-jour (liseré rose sur le personnage), la lune, une douce lumière violette de notre côté
lampe("SUN", (0, 0, 10), 5.5, hexa("ff9cb8"), vise=Vector((0, 0, 10)) - az_el(CAP + 26, 7)).data.angle = 0.05
lampe("SUN", (0, 0, 10), 4.5, hexa("e6dcff"), vise=Vector((0, 0, 10)) - LUNE).data.angle = 0.03  # la lune en contre-jour : liseré froid
lampe("AREA", P(-1.6, -1.8, 1.0), 45, hexa("9a8cff"), taille=2.5, vise=P(0, 0.1, 0.45))
lampe("SPOT", P(0.9, 1.6, 1.1), 90, hexa("ff6fbf"), 0.2, vise=P(0, 0.1, 0.55)).data.spot_size = math.radians(35)  # liseré rose côté ville

# --- La guirlande : étoiles en papier et ampoules chaudes entre les deux antennes, poussières de lumière (« devant »)
corde = mat("corde", principled((0.85, 0.83, 0.8), 0.9))
papier = mat("papier", principled(hexa("ffd21f"), 0.7, hexa("ffc21a"), 1.2, **{"Subsurface Weight": 0.3}))
verre_chaud = mat("ampoule_g", emission(hexa("ffcf86"), 30))


def chainette(t):
    return A1.lerp(A2, t) - Vector((0, 0, 0.8 * 4 * t * (1 - t)))


crv = bpy.data.curves.new("guirlande", "CURVE")
crv.dimensions, crv.bevel_depth, crv.bevel_resolution = "3D", 0.006, 3
sp = crv.splines.new("POLY")
sp.points.add(60)
for i, p in enumerate(sp.points):
    p.co = (*chainette(i / 60), 1)
o = bpy.data.objects.new("guirlande", crv)
DEVANT.objects.link(o)
o.data.materials.append(corde)


def etoile(rayon, branches):
    m = bpy.data.meshes.new("etoile")
    bm = bmesh.new()
    vs = [bm.verts.new((math.cos(math.pi * i / branches) * (rayon if i % 2 == 0 else rayon * 0.45), 0,
                        math.sin(math.pi * i / branches) * (rayon if i % 2 == 0 else rayon * 0.45))) for i in range(branches * 2)]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0.012, 0))
    bm.to_mesh(m)
    bm.free()
    return m


for t, taille, fil_l in ((0.56, 0.14, 0.08), (0.66, 0.11, 0.2), (0.77, 0.14, 0.1), (0.88, 0.1, 0.16)):
    a = chainette(t)
    s = bpy.data.objects.new("etoile", etoile(taille, random.choice((7, 8, 9))))
    s.location = a - Vector((0, 0, fil_l + taille))
    s.rotation_euler = (random.uniform(-0.3, 0.3), 0, random.uniform(-0.5, 0.5))
    DEVANT.objects.link(s)
    s.data.materials.append(papier)
    c2 = bpy.data.curves.new("fil", "CURVE")
    c2.dimensions, c2.bevel_depth = "3D", 0.003
    s2 = c2.splines.new("POLY"); s2.points.add(1)
    s2.points[0].co, s2.points[1].co = (*a, 1), (*(a - Vector((0, 0, fil_l + taille * 0.6))), 1)
    f2 = bpy.data.objects.new("fil", c2)
    DEVANT.objects.link(f2)
    f2.data.materials.append(corde)


def halo_mat(nt):  # disque tourné vers la caméra : lumière au centre, transparent au bord
    tc = nt.nodes.new("ShaderNodeTexCoord")
    d = node(nt, "ShaderNodeVectorMath", "LENGTH"); nt.links.new(tc.outputs["Object"], d.inputs[0])
    f = calc(nt, "POWER", calc(nt, "MAXIMUM", calc(nt, "SUBTRACT", 1.0, d.outputs["Value"]), 0.0), 2.2)
    e = node(nt, "ShaderNodeEmission", i0=rgba("ffbe6e"), i1=4.0)
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    m = nt.nodes.new("ShaderNodeMixShader"); nt.links.new(f, m.inputs[0]); nt.links.new(tr.outputs[0], m.inputs[1]); nt.links.new(e.outputs[0], m.inputs[2])
    return m.outputs[0]


HALO = mat("halo", halo_mat)
for i in range(13):
    t = (i + 0.5) / 13
    a = chainette(t) - Vector((0, 0, 0.05))
    sphere(0.018, a, verre_chaud, scale=(1, 1, 1.3), c=DEVANT)
    bpy.ops.mesh.primitive_circle_add(vertices=32, radius=1, fill_type="NGON", location=a)
    hl = link(bpy.context.object, DEVANT)
    hl.scale = (0.11, 0.11, 0.11)
    hl.rotation_euler = (cam_pos - a).to_track_quat("Z", "Y").to_euler()
    hl.data.materials.append(HALO)
    lampe("POINT", a, 0.6, hexa("ffbe6e"), 0.02)

poussiere = mat("poussiere", emission(hexa("ffd9a8"), 25))
for _ in range(28):
    sphere(random.uniform(0.003, 0.007), (random.uniform(-3, 6), random.uniform(4, 10), random.uniform(0.8, 3.0)), poussiere, c=DEVANT, lisse=False)

# --- Caméra -----------------------------------------------------------------------------------------------------
cam_data = bpy.data.cameras.new("camera")
cam = bpy.data.objects.new("camera", cam_data)
sc.collection.objects.link(cam)
VUES = {  # position, point visé, focale
    "fond": (cam_pos, VUE["vise"], VUE["focale"]),
    "perso-a": (P(-1.5, -1.95, 0.4), P(-0.12, 0.15, 0.42), 70),
    "perso-b": (P(1.5, 1.7, 0.9), P(0, 0.2, 0.4), 50),
    "perso-c": (P(-1.7, 0.6, 0.7), P(-0.1, 0.15, 0.4), 50),
    "perso-d": (P(0.5, -1.3, 1.7), P(0, 0.1, 0.45), 50),
}
loc, vise, focale = VUES.get(MODE, VUES["fond"])
cam.location = loc
cam.rotation_euler = (Vector(vise) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
cam_data.lens = focale
sc.camera = cam

if MODE == "devant":
    FOND.hide_render = True
else:
    DEVANT.hide_render = MODE in ("fond", "film")  # « apercu » : tout dans la même image
if MODE == "film":
    a, b = (int(v) for v in args[6].split(":")) if len(args) > 6 else (1, IMAGES)
    sc.frame_start, sc.frame_end = a, b
    sc.render.fps = 24
    sc.render.use_persistent_data = True  # la ville et le personnage ne se reconstruisent pas à chaque image
    bpy.app.handlers.frame_change_pre.append(vent_dans_echarpe)
    sc.render.filepath = OUT.rstrip("/") + "/"
    bpy.ops.render.render(animation=True)
else:
    sc.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
print("rendu :", OUT)
