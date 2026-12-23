"""Convert the downloaded Ferrari F12 .blend into the game's normalised car GLB.

  blender -b --factory-startup -Y ferrari.blend -P tools/blender/convert_f12.py -- out.glb

(-Y: never run scripts stored in a downloaded file.)
Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from mathutils import Matrix, Vector

out = sys.argv[sys.argv.index('--') + 1]
IMG = {i.name: i for i in bpy.data.images}


def mat(name, color=(1, 1, 1), metal=0.0, rough=0.5, alpha=1.0, coat=0.0, emit=None, image=None, size=512):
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
        img = IMG[image]
        if img.size[0] > size:
            img.scale(size, size)
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = img
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


M = {
    'body': mat('f12_body', (0.6, 0.01, 0.01), 0.4, 0.3, coat=1),
    'black': mat('f12_black', (0.012, 0.012, 0.013), 0.1, 0.4),
    'detail': mat('f12_detail', metal=0.2, rough=0.4, image='nodamage_lod0.JPG', size=1024),
    'under': mat('f12_underbody', (0.03, 0.03, 0.03), 0.2, 0.7),
    'chrome': mat('f12_exhaust', (0.5, 0.5, 0.52), 1, 0.25),
    'glass': mat('f12_glass', (0.02, 0.03, 0.04), 0.1, 0.04, alpha=0.6),
    'lens': mat('f12_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.16),
    'lamps': mat('f12_lamps', metal=0.3, rough=0.25, image='lights_lod0.JPG', size=512),
    'head': mat('f12_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('f12_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'cabin': mat('f12_interior', (0.035, 0.033, 0.032), 0, 0.85),
    'leather': mat('f12_leather', (0.36, 0.15, 0.04), 0, 0.8),
    'plate': mat('f12_plate', (0.7, 0.7, 0.7), 0, 0.6),
    'rim': mat('f12_rim', (0.36, 0.37, 0.4), 0.9, 0.3),
    'tyre': mat('f12_tyre', (0.018, 0.018, 0.018), 0, 0.88),
    'side': mat('f12_sidewall', rough=0.85, image='pzero_sidewall.JPG', size=512),
    'disc': mat('f12_disc', metal=0.4, rough=0.4, image='d.JPG', size=256),
    'cap': mat('f12_cap', metal=0.5, rough=0.35, image='wheel_lod0.JPG', size=512),  # rim centre with the badge
}
TEXTURED = {'detail', 'lamps', 'side', 'disc', 'cap'}
RULES = {
    'primary': 'body', 'primary.001': 'body', 'chassis.4': 'black', 'bodyshell.1': 'detail', 'bodyshell.002': 'detail',
    'bodyshell.0': 'lamps', 'bumper_r.4': 'lamps', 'bodyshell.3': 'under', 'bodyshell.7': 'under', 'bodyshell.11': 'under',
    'bumper_r.11': 'under', 'bodyshell.17': 'under', 'bodyshell.18': 'under', 'bodyshell.19': 'under', 'bodyshell.23': 'black', 'bodyshell.24': 'under',
    'door_dside_f.16': 'black', 'headlight_r.1': 'glass', 'plater.0': 'black', 'plater.1': 'plate',
    'left front light': 'head', 'right front light': 'head', 'left rear light': 'tail', 'right rear light': 'tail',
    'chassis.19': 'leather', 'secondary.001': 'leather',
    'secondary.004': 'rim', 'wheel_lr.6': 'cap', 'wheel_lr.2': 'tyre', 'wheel_lr.3': 'side', 'wheel_lr.0': 'disc',
}
# How much of each kind survives the simplification
KEEP = {'body': 0.32, 'black': 0.16, 'detail': 0.4, 'under': 0.1, 'cabin': 0.07, 'leather': 0.08, 'rim': 0.36, 'tyre': 0.5, 'lens': 0.5, 'tail': 0.5}


def rule(obj, name):
    # The rear window frame is stored three times in the same place: keep only the black one
    if obj == 'boot' and name in ('bodyshell.1', 'bodyshell.23'):
        return None
    if obj == 'brakelight_m':
        return 'tail'
    if name == 'headlight_r.1' and obj.startswith(('headlight', 'taillight', 'bumper')):
        return 'lens'
    if name.startswith(('indicator', 'revlight')):
        return 'lamps'
    return RULES.get(name, 'cabin')


SKIP = ('Plane', 'Cylinder', 'door_dside_r', 'door_pside_r')
WHEELS = {'wheel_lf': 'wheel_fl', 'wheel_lr': 'wheel_rl'}  # the right-hand ones are made from these
groups = {'body': [], 'wheel_fl': [], 'wheel_rl': []}
scene = bpy.context.scene
for o in [o for o in scene.objects if o.type == 'MESH']:
    if o.name.startswith(SKIP) or (o.name.startswith('wheel_') and o.name not in WHEELS):
        continue
    kinds = [rule(o.name, s.material.name) for s in o.material_slots]
    whole = bmesh.new()
    whole.from_mesh(o.data)
    whole.transform(Matrix.Rotation(math.pi, 4, 'Z') @ o.matrix_world)  # front to -Y
    if o.matrix_world.determinant() < 0:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    for kind in dict.fromkeys(k for k in kinds if k):
        # One object per kind, so every kind gets its own amount of simplification
        bm = whole.copy()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if kinds[f.material_index] != kind], context='FACES')
        if not bm.faces:
            bm.free()
            continue
        for f in bm.faces:
            f.material_index = 0
        # Same single UV map everywhere (or none), otherwise joining leaves several half-empty ones
        uv = bm.loops.layers.uv
        used = uv.active.name if kind in TEXTURED and uv.active else None
        for n in [n for n in uv.keys() if n != used]:
            uv.remove(uv[n])
        for layers in (bm.loops.layers.color, bm.loops.layers.float_color, bm.verts.layers.float_color):
            while layers:
                layers.remove(layers[0])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
        me = bpy.data.meshes.new(f'{o.name}|{kind}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(M[kind])
        if me.uv_layers:
            me.uv_layers[0].name = 'UVMap'
        part = bpy.data.objects.new(me.name, me)
        scene.collection.objects.link(part)
        if kind in KEEP and len(me.polygons) > 200:
            part.modifiers.new('d', 'DECIMATE').ratio = KEEP[kind]
        groups[WHEELS.get(o.name, 'body')].append(part)
    whole.free()

keep = {p for g in groups.values() for p in g}
for o in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(o)

done = {}
for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    if len(objs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    done[name] = o

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
hubs = {}
for name in ('wheel_fl', 'wheel_rl'):
    o = done[name]
    hubs[name] = Vector([sum(bounds(o, i)) / 2 for i in range(3)])
    o.data.transform(Matrix.Translation(-hubs[name]))
ground = min(h.z + bounds(done[n], 2)[0] for n, h in hubs.items())
done['body'].data.transform(Matrix.Translation((0, 0, -ground)))
for left, right in (('wheel_fl', 'wheel_fr'), ('wheel_rl', 'wheel_rr')):
    h = hubs[left] - Vector((0, 0, ground))
    done[left].location = h
    twin = bpy.data.objects.new(right, done[left].data)  # same mesh, turned to face the other way
    twin.location = (-h.x, h.y, h.z)
    twin.rotation_euler.z = math.pi
    scene.collection.objects.link(twin)

for o in bpy.data.objects:
    if o.type == 'MESH':
        o.data.calc_loop_triangles()
        print('PART', o.name, len(o.data.loop_triangles), [m.name for m in o.data.materials], [u.name for u in o.data.uv_layers], [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_image_format='JPEG', export_animations=False, use_selection=True)
