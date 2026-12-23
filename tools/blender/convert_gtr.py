"""Convert the downloaded Nissan GT-R Nismo .blend into the game's normalised car GLB.

  blender -b --factory-startup -Y Nissan_GTR_nismo_2022.blend -P tools/blender/convert_gtr.py -- out.glb

(-Y: never run scripts stored in a downloaded file.)
Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from mathutils import Matrix, Vector

out = sys.argv[sys.argv.index('--') + 1]
SCALE = 4.71 / 3.283  # the file is 3.28 units long, the real car 4.71 m


def mat(name, color=(1, 1, 1), metal=0.0, rough=0.5, alpha=1.0, coat=0.0, emit=None, image=None, size=256):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 1
    if image:
        img = next(i for i in bpy.data.images if i.name.startswith(image) and 'Normal' not in i.name and 'Occlusion' not in i.name)
        img.scale(size, size)
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = img
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


M = {
    'body': mat('gtr_body', (0.7, 0.68, 0.64), 0.4, 0.3, coat=1),
    'carbon': mat('gtr_carbon', (0.022, 0.022, 0.024), 0.3, 0.3, coat=0.6),
    'black': mat('gtr_black', (0.01, 0.01, 0.011), 0.1, 0.4),
    'window': mat('gtr_window', (0.008, 0.009, 0.011), 0.2, 0.06),
    'chrome': mat('gtr_chrome', (0.62, 0.62, 0.64), 1, 0.2),
    'red': mat('gtr_red', (0.45, 0.004, 0.006), 0.3, 0.3),
    'amber': mat('gtr_amber', (0.9, 0.3, 0.01), 0, 0.3),
    'lens': mat('gtr_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.14),
    'head': mat('gtr_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('gtr_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'tyre': mat('gtr_tyre', (0.018, 0.018, 0.018), 0, 0.88),
    'rim': mat('gtr_rim', (0.02, 0.02, 0.022), 0.6, 0.28),
    'yellow': mat('gtr_caliper', (0.6, 0.32, 0.01), 0, 0.3),
    'caliper': mat('gtr_caliper_logo', rough=0.3, image='caliper'),
    'disc': mat('gtr_disc', metal=0.3, rough=0.45, image='carbonbrake'),
}
TEXTURED = {'caliper', 'disc'}
NAMED = {'bodycolor': 'body', 'brakerotor': 'disc'}
# The file's materials are called "material.NNN" (in Japanese); the rest are sorted by colour below
NUMBERED = {
    **dict.fromkeys((24, 27, 35, 61), 'carbon'), **dict.fromkeys((40, 41), 'window'), **dict.fromkeys((30, 37, 42, 53, 653), 'lens'),
    **dict.fromkeys((39, 636, 643), 'head'), **dict.fromkeys((54, 55, 70), 'tail'), **dict.fromkeys((15, 526), 'caliper'),
    **dict.fromkeys((522, 527), 'yellow'), 646: 'amber', 16: 'tyre', 86: 'rim',
}


def rule(m):
    if not m:
        return 'black'
    stem, _, num = m.name.partition('.')
    if stem in NAMED:
        return NAMED[stem]
    if num.isdigit() and int(num) in NUMBERED:
        return NUMBERED[int(num)]
    b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not b:
        return 'lens'  # the file builds clear glass from other shaders
    r, g, bl = b.inputs['Base Color'].default_value[:3]
    if r > 0.2 and g < 0.05:
        return 'red'
    return 'chrome' if max(r, g, bl) > 0.18 else 'black'


# Object -> wheel. Each object holds the left and the right wheel; only the left one is used.
WHEELS = {
    'GTR.122': 'wheel_fl', '平面': 'wheel_fl', 'GTR.097': 'wheel_fl', '円': 'wheel_fl', '円.003': 'wheel_fl', 'GTR.003': 'wheel_fl', 'GTR.113': 'wheel_fl',
    'GTR.042': 'wheel_rl', '平面.001': 'wheel_rl', 'GTR.096': 'wheel_rl', '円.001': 'wheel_rl', '円.002': 'wheel_rl', 'GTR.007': 'wheel_rl', 'GTR.075': 'wheel_rl',
}
# Triangles to keep. Lettering, LEDs and wipers are modelled far finer than a toy car needs.
BUDGET = {
    'GTR.030': 7500, 'GTR.031': 2600, 'GTR.038': 5200, 'GTR.010': 4400, 'GTR.037': 3600, 'GTR.009': 2400, 'GTR.054': 2400, 'GTR.039': 1600, 'GTR.018': 1600, 'GTR.013': 2200,
    'GTR.024': 2200, 'GTR.101': 1200, 'GTR.029': 7760, 'GTR.069': 1600, 'GTR.073': 800, 'GTR.072': 500, 'GTR.074': 900, 'GTR.111': 1600,
    'GTR.001': 1200, 'GTR': 900, 'GTR.076': 900, 'GTR.102': 900, 'GTR.103': 900, 'GTR.095': 900, 'GTR.091': 900, 'GTR.080': 700, 'GTR.079': 500, 'GTR.093': 500, 'GTR.094': 500, 'GTR.092': 2600,
    'GTR.122': 1500, 'GTR.042': 1500, '平面': 2600, '平面.001': 2600, 'GTR.096': 400, 'GTR.097': 400, '円': 120, '円.001': 120, '円.002': 300, '円.003': 300, 'GTR.003': 700, 'GTR.007': 700, 'GTR.075': 300, 'GTR.113': 300,
}
OTHER = 360
SKIP = {'GTR.034'}  # honeycomb inside the rear corner vents: 24,000 triangles, a black panel sits behind it

source = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.data.vertices and o.name not in SKIP]
for o in source:
    for m in list(o.modifiers):
        if m.type == 'SUBSURF':
            m.levels = m.render_levels = 0 if len(o.data.polygons) > 2000 else 1
        elif m.type == 'SOLIDIFY':
            o.modifiers.remove(m)  # invisible inner faces
bpy.context.view_layer.update()

groups = {'body': [], 'wheel_fl': [], 'wheel_rl': []}
dg = bpy.context.evaluated_depsgraph_get()
for o in source:
    group = WHEELS.get(o.name, 'body')
    kinds = [rule(s.material) for s in o.material_slots]
    whole = bmesh.new()
    ev = o.evaluated_get(dg)
    whole.from_mesh(ev.to_mesh())
    ev.to_mesh_clear()
    whole.transform(Matrix.Scale(SCALE, 4) @ o.matrix_world)
    if o.matrix_world.determinant() < 0:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    if group != 'body':
        bmesh.ops.delete(whole, geom=[f for f in whole.faces if f.calc_center_median().x < 0], context='FACES')
    total = sum(len(f.verts) - 2 for f in whole.faces)
    ratio = BUDGET.get(o.name, OTHER) / total
    for kind in dict.fromkeys(kinds):
        bm = whole.copy()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if kinds[f.material_index] != kind], context='FACES')
        if not bm.faces:
            bm.free()
            continue
        for f in bm.faces:
            f.material_index = 0
        uv = bm.loops.layers.uv
        used = uv.active.name if kind in TEXTURED and uv.active else None
        for n in [n for n in uv.keys() if n != used]:
            uv.remove(uv[n])
        for layers in (bm.loops.layers.color, bm.loops.layers.float_color, bm.verts.layers.float_color):
            while layers:
                layers.remove(layers[0])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
        me = bpy.data.meshes.new(f'{o.name}|{kind}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(M[kind])
        if me.uv_layers:
            me.uv_layers[0].name = 'UVMap'
        part = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(part)
        if ratio < 0.95:
            part.modifiers.new('d', 'DECIMATE').ratio = ratio
        groups[group].append(part)
    whole.free()

keep = {p for g in groups.values() for p in g}
for o in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(o)

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
done, hubs = {}, {}
for name, objs in groups.items():
    tyre = next((o for o in objs if o.name.endswith('|tyre')), None)
    if tyre:
        hubs[name] = Vector([sum(bounds(tyre, i)) / 2 for i in range(3)])
        low = hubs[name].z - bounds(tyre, 2)[0]
        ground = min(hubs[name].z - low, globals().get('ground', 1e9))
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    done[name] = o

done['body'].data.transform(Matrix.Translation((0, 0, -ground)))
for left, right in (('wheel_fl', 'wheel_fr'), ('wheel_rl', 'wheel_rr')):
    done[left].data.transform(Matrix.Translation(-hubs[left]))
    h = hubs[left] - Vector((0, 0, ground))
    done[left].location = h
    twin = bpy.data.objects.new(right, done[left].data)  # same mesh, turned to face the other way
    twin.location = (-h.x, h.y, h.z)
    twin.rotation_euler.z = math.pi
    bpy.context.scene.collection.objects.link(twin)

for o in bpy.data.objects:
    o.data.calc_loop_triangles()
    print('PART', o.name, len(o.data.loop_triangles), len(o.data.materials), [u.name for u in o.data.uv_layers], [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_image_format='JPEG', export_animations=False, use_selection=True)
