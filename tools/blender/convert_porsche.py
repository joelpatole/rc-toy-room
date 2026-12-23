"""Convert the downloaded Porsche 911 Turbo S .blend into the game's normalised car GLB.

  blender -b --factory-startup -Y porsche_blend.blend -P tools/blender/convert_porsche.py -- textures_dir out.glb

(-Y: never run scripts stored in a downloaded file.)
Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, os, sys
from mathutils import Matrix, Vector

texdir, out = sys.argv[sys.argv.index('--') + 1:][:2]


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
        img = bpy.data.images.load(os.path.join(texdir, image))
        img.scale(size, size)
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = img
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


M = {
    'body': mat('p911_body', (0.02, 0.38, 0.6), 0.4, 0.3, coat=1),
    'trim': mat('p911_trim', (0.03, 0.03, 0.032), 0.2, 0.3),
    'black': mat('p911_black', (0.01, 0.01, 0.011), 0.1, 0.45),
    'under': mat('p911_underbody', (0.008, 0.008, 0.008), 0, 0.9),
    'window': mat('p911_window', (0.008, 0.009, 0.011), 0.2, 0.06),
    'chrome': mat('p911_chrome', (0.6, 0.6, 0.62), 1, 0.15),
    'badge': mat('p911_badge', metal=0.2, rough=0.35, image='amblem.png', size=128),
    'lens': mat('p911_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.16),
    'amber': mat('p911_signal', (0.9, 0.3, 0.01), 0, 0.3),
    'head': mat('p911_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('p911_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'wheel': mat('p911_wheel', metal=0.25, rough=0.4, image='janttto.png', size=1024),
}
TEXTURED = {'badge', 'wheel'}
RULES = {
    'AmblemPorsche': 'badge', 'Black': 'black', 'Body': 'body', 'Gray': 'trim', 'HeadlightsInside': 'trim', 'Leftsignal': 'amber', 'Rightsignal': 'amber',
    'Mirrors': 'chrome', 'HeadlightsCOVER': 'head', 'HeadlightsCOVER.001': 'lens', 'Headlights': 'head', 'Headlights.001': 'chrome', 'Plane.016': 'black',
    'RearlightsCOVER': 'tail', 'RearlightsCOVER.001': 'tail', 'RearlightsCOVER.002': 'tail', 'RearlightsCOVER.003': 'chrome', 'SignalsCover': 'lens',
    'TEXT': 'black', 'Trim': 'black', 'Trim.001': 'black', 'Underbody': 'under', 'Windows': 'window', 'RIM': 'wheel', 'RIM.002': 'wheel',
}  # Not used: Rearlights* (hidden behind solid covers) and the right-hand wheels (made from the left ones)
WHEELS = {'RIM': 'wheel_fl', 'RIM.002': 'wheel_rl'}

for o in bpy.data.objects:
    for m in [m for m in o.modifiers if m.type == 'EDGE_SPLIT']:
        o.modifiers.remove(m)  # shading is redone below, on connected faces
bpy.context.view_layer.update()

groups = {'body': [], 'wheel_fl': [], 'wheel_rl': []}
dg = bpy.context.evaluated_depsgraph_get()
for name, kind in RULES.items():
    o = bpy.data.objects[name]
    bm = bmesh.new()
    bm.from_mesh(o.evaluated_get(dg).to_mesh())
    bm.transform(o.matrix_world)
    if o.matrix_world.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = 0
    uv = bm.loops.layers.uv
    used = uv.active.name if kind in TEXTURED else None
    for n in [n for n in uv.keys() if n != used]:
        uv.remove(uv[n])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
    me = bpy.data.meshes.new(f'{name}|{kind}')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[kind])
    if me.uv_layers:
        me.uv_layers[0].name = 'UVMap'
    part = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(part)
    groups[WHEELS.get(name, 'body')].append(part)

keep = {p for g in groups.values() for p in g}
for o in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(o)

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
done, hubs = {}, {}
for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    done[name] = o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    if name != 'body':
        hubs[name] = Vector([sum(bounds(o, i)) / 2 for i in range(3)])

ground = min(bounds(done[n], 2)[0] for n in hubs)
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
