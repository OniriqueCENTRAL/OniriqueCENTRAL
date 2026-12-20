# Rend le logo en 3D : blender -b -P logo-ios/sigil-3d.py -- <dossier de travail> <sortie> <taille> <échantillons> <matière>...
import bpy, sys
import numpy as np
from mathutils import Vector
travail, sortie, taille, ech, *matieres = sys.argv[sys.argv.index('--') + 1:]
N = 1536

def relief(nom, socle, large, haut, rond):
    d = np.fromfile(f'{travail}/{nom}.f32', np.float32).reshape(N, N)
    k = np.clip(d / large, 0, 1)
    dos = np.sqrt(1 - (1 - k) ** 2) if rond else 1 - (1 - k) ** 1.45
    z = (np.clip((d + .7) / 1.4, 0, 1) * (socle + .04) - .04) + dos * haut
    v = d > -2.5
    q = v[:-1, :-1] | v[1:, :-1] | v[:-1, 1:] | v[1:, 1:]
    i = np.arange(N * N).reshape(N, N)
    f = np.stack([i[1:, :-1][q], i[1:, 1:][q], i[:-1, 1:][q], i[:-1, :-1][q]], 1)
    u, inv = np.unique(f, return_inverse=True); f = inv.reshape(-1, 4)
    y, x = np.divmod(u, N)
    co = np.stack([(x + .5) / N * 2 - 1, 1 - (y + .5) / N * 2, z.ravel()[u]], 1).astype(np.float32)
    me = bpy.data.meshes.new(nom); me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel())
    me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32))
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, 4, dtype=np.int32))
    me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    ob = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(ob); return ob

def matiere(nom, **k):
    ma = bpy.data.materials.new(nom); ma.use_nodes = True; b = ma.node_tree.nodes['Principled BSDF']
    for c, v in k.items(): b.inputs[c.replace('_', ' ')].default_value = v
    return ma, ma.node_tree, b

def rampe(nt, stops):
    r = nt.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for x, (p, c) in zip(e, stops): x.position = p; x.color = (*c, 1)
    return r

def scene(m):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    rond = m == 'ivoire'
    if m == 'ivoire': ma, nt, b = matiere(m, Base_Color=(1, .93, .9, 1), Roughness=.26, Coat_Weight=.9, Coat_Roughness=.06, Subsurface_Weight=.12, Subsurface_Radius=(.06, .02, .015), Subsurface_Scale=.6)
    if m == 'chrome': ma, nt, b = matiere(m, Base_Color=(.97, .93, .92, 1), Metallic=1, Roughness=.13)
    if m == 'braise':
        ma, nt, b = matiere(m, Base_Color=(.5, .03, .035, 1), Roughness=.22, Coat_Weight=1, Coat_Roughness=.08, Emission_Strength=1.5)
        g, l = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeVectorMath'); l.operation = 'LENGTH'
        r = rampe(nt, [(0, (1, .5, .3)), (.2, (1, .15, .08)), (.45, (.6, .012, .02)), (.95, (.22, .002, .008))])
        nt.links.new(g.outputs['Position'], l.inputs[0]); nt.links.new(l.outputs['Value'], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs['Emission Color'])
    for ob in (relief('anneau', .05, 44 if rond else 72, .1 if rond else .12, rond), relief('aiguille', .13, 34, .07, rond)): ob.data.materials.append(ma)

    # Fond : le dégradé rouge vers noir du logo, en laque.
    fm, nt, b = matiere('fond', Roughness=.45, Specular_IOR_Level=.08)
    g, s, a = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeMapRange')
    a.inputs['From Min'].default_value, a.inputs['From Max'].default_value = -1, 1
    r = rampe(nt, [(0, (.004, .002, .003)), (1, (.06, .006, .01))] if m == 'braise' else [(0, (.004, .001, .002)), (.45, (.04, .0015, .005)), (1, (.2, .003, .01))])
    nt.links.new(g.outputs['Position'], s.inputs[0]); nt.links.new(s.outputs['Y'], a.inputs[0]); nt.links.new(a.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs['Base Color'])
    l = nt.nodes.new('ShaderNodeVectorMath'); l.operation = 'LENGTH'  # lueur de braise derrière le logo
    h = rampe(nt, [(0, (.5, .012, .03)), (.35, (.3, .006, .016)), (.62, (.07, .001, .004)), (.95, (0, 0, 0))])
    nt.links.new(g.outputs['Position'], l.inputs[0]); nt.links.new(l.outputs['Value'], h.inputs[0]); nt.links.new(h.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .35 if m == 'braise' else .75
    bpy.ops.mesh.primitive_plane_add(size=12); bpy.context.object.data.materials.append(fm)

    # Studio : bandes claires en haut à gauche, rouge en bas à droite (c'est ce que le métal reflète).
    w = sc.world = bpy.data.worlds.new('w'); w.use_nodes = True; nt = w.node_tree
    t, dot, a = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeVectorMath'), nt.nodes.new('ShaderNodeMapRange')
    dot.operation = 'DOT_PRODUCT'; dot.inputs[1].default_value = (-.5, .85, .12); a.inputs['From Min'].default_value = -1
    r = rampe(nt, [(0, (1, .55, .55)), (.12, (.75, .2, .22)), (.26, (.09, .015, .02)), (.4, (.02, .01, .012)), (.5, (.5, .42, .42)), (.6, (.14, .1, .105)), (.72, (1, .95, .94)), (.86, (.62, .55, .55)), (1, (1, .98, .97))])
    nt.links.new(t.outputs['Generated'], dot.inputs[0]); nt.links.new(dot.outputs['Value'], a.inputs[0]); nt.links.new(a.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], nt.nodes['Background'].inputs[0])
    nt.nodes['Background'].inputs[1].default_value = {'chrome': 1.5, 'ivoire': .7, 'braise': .32}[m]
    for x, y, z, e, c in [(-1.6, 2.4, 2.6, 75, (1, .95, .92)), (2.4, -1.6, 1.1, 26, (1, .12, .14))]:
        bpy.ops.object.light_add(type='AREA', location=(x, y, z)); l = bpy.context.object
        l.data.energy, l.data.size, l.data.color = e * {'ivoire': 1.5, 'chrome': 1, 'braise': .9}[m], 1.1, c
        l.rotation_euler = (-Vector((x, y, z))).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.object.camera_add(location=(0, 0, 6)); sc.camera = bpy.context.object
    sc.camera.data.type = 'ORTHO'; sc.camera.data.ortho_scale = 2
    sc.render.engine = 'CYCLES'; sc.cycles.samples = int(ech); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5
    sc.render.resolution_x = sc.render.resolution_y = int(taille)
    sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.color_mode = 'RGB'
    sc.render.filepath = f'{sortie}/{m}.png'; bpy.ops.render.render(write_still=True)

for m in matieres: scene(m)
