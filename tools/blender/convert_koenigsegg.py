"""Convert the downloaded Koenigsegg .blend into the game's normalised car GLB.

  blender -b --factory-startup -Y Koenigsegg_alterado.blend -P tools/blender/convert_koenigsegg.py -- out.glb

(-Y: never run scripts stored in a downloaded file.)
Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from mathutils import Matrix, Vector

out = sys.argv[sys.argv.index('--') + 1]
# The file is 428.4 units long with the front at +X; the real car is 4.5 m. Front goes to -Y.
FIX = Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Scale(4.5 / 428.4, 4)


def mat(name, color, metal=0.0, rough=0.5, alpha=1.0, coat=0.0, emit=None):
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
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


M = {
    'body': mat('kg_body', (0.8, 0.2, 0.01), 0.4, 0.3, coat=1),
    'carbon': mat('kg_carbon', (0.022, 0.022, 0.024), 0.3, 0.3, coat=0.6),
    'black': mat('kg_black', (0.01, 0.01, 0.011), 0.1, 0.5),
    'cabin': mat('kg_interior', (0.035, 0.034, 0.034), 0, 0.85),
    'glass': mat('kg_glass', (0.02, 0.03, 0.04), 0.1, 0.04, alpha=0.6),
    'lens': mat('kg_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.16),
    'chrome': mat('kg_chrome', (0.6, 0.6, 0.62), 1, 0.2),
    'head': mat('kg_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('kg_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'tyre': mat('kg_tyre', (0.018, 0.018, 0.018), 0, 0.88),
    'rim': mat('kg_rim', (0.1, 0.1, 0.108), 0.85, 0.3),
    'disc': mat('kg_disc', (0.16, 0.16, 0.165), 0.6, 0.45),
    'caliper': mat('kg_caliper', (0.75, 0.16, 0.01), 0.1, 0.35),
}
KINDS = list(M)
RULES = {'Car Texture': 'body', 'Carbon.003': 'carbon', 'Carbon.002': 'cabin', 'Carbon': 'carbon', 'Carbon.001': 'black', 'Window Glass': 'glass', 'Rear Lights': 'tail'}
BUDGET = {'body': 30000, 'carbon': 13000, 'cabin': 5000, 'glass': 1500, 'black': 1500, 'tail': 600, 'rim': 3000, 'tyre': 1400}


def pieces(bm):
    """Connected pieces as (faces, low corner, high corner)."""
    seen = set()
    for f in bm.faces:
        if f in seen:
            continue
        seen.add(f)
        stack, comp = [f], []
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        co = [v.co for g in comp for v in g.verts]
        yield comp, Vector([min(c[i] for c in co) for i in range(3)]), Vector([max(c[i] for c in co) for i in range(3)])


def body_kind(name, lo, hi):
    kind, size, mid = RULES[name], hi - lo, (lo + hi) / 2
    if kind == 'carbon' and mid.y < -1.55 and 0.55 < abs(mid.x) < 0.8 and max(size) < 0.2:
        return 'head' if size.y < 0.04 else 'chrome'  # ring and projector behind the front lens
    if kind == 'glass' and abs(mid.y) > 1.5:
        return 'lens'
    if kind == 'carbon' and mid.y > 1.9 and abs(mid.x) < 0.1 and size.x < 0.45 and mid.z < 0:
        return 'chrome'  # centre exhaust
    return kind


def wheel_kind(lo, hi, hub, radius):
    size, mid = hi - lo, (lo + hi) / 2
    off = math.hypot(mid.y - hub.y, mid.z - hub.z)
    if off > 0.13:
        return 'caliper'
    if size.z > radius * 1.9:
        return 'tyre'
    if size.x < 0.03 and 0.2 < size.z < 0.45:
        return 'disc'
    return 'chrome' if size.z < 0.08 else 'rim'


groups = {'body': [], 'wheel_fl': [], 'wheel_rl': []}
hubs = {}


def add(bm, kind, group):
    for f in bm.faces:
        f.material_index = 0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
    me = bpy.data.meshes.new(f'{group}|{kind}')
    bm.to_mesh(me)
    n = sum(len(f.verts) - 2 for f in bm.faces)
    bm.free()
    me.materials.append(M[kind])
    part = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(part)
    ratio = BUDGET.get(kind, 1e9) / n
    if ratio < 0.95:
        part.modifiers.new('d', 'DECIMATE').ratio = ratio
    groups[group].append(part)
    print('KIND', group, kind, n)


def split(bm, group, only=None):
    for i, kind in enumerate(KINDS):
        if only and kind not in only:
            continue
        part = bm.copy()
        bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index != i], context='FACES')
        add(part, kind, group) if part.faces else part.free()


for name in ('Body', 'FL', 'FR', 'RL', 'RR'):
    o = bpy.data.objects[name]
    names = [s.material.name for s in o.material_slots]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    while bm.loops.layers.uv:
        bm.loops.layers.uv.remove(bm.loops.layers.uv[0])
    bm.transform(FIX @ o.matrix_world)
    if (FIX @ o.matrix_world).determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if name != 'Body':
        co = [v.co for v in bm.verts]
        lo, hi = (Vector([f(c[i] for c in co) for i in range(3)]) for f in (min, max))
        hub, radius = (lo + hi) / 2, (hi.z - lo.z) / 2
        for comp, a, b in pieces(bm):
            k = KINDS.index(wheel_kind(a, b, hub, radius))
            for f in comp:
                f.material_index = k
        if name in ('FL', 'RL'):
            hubs[f'wheel_{name.lower()}'] = (hub, radius)
            split(bm, f'wheel_{name.lower()}', [k for k in KINDS if k != 'caliper'])
        split(bm, 'body', ['caliper'])  # calipers must not spin
        continue
    for comp, a, b in pieces(bm):
        for f in comp:
            f.material_index = KINDS.index(body_kind(names[f.material_index], a, b))
    # Smooth once (the file does it three times: 1.8 million triangles)
    me = bpy.data.meshes.new('smooth')
    bm.to_mesh(me)
    for _ in KINDS:
        me.materials.append(None)
    tmp = bpy.data.objects.new('smooth', me)
    bpy.context.scene.collection.objects.link(tmp)
    tmp.modifiers.new('s', 'SUBSURF').levels = 1
    bm.clear()
    bm.from_mesh(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
    split(bm, 'body')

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
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    done[name] = o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name

ground = min(h.z - r for h, r in hubs.values())
done['body'].data.transform(Matrix.Translation((0, 0, -ground)))
for left, right in (('wheel_fl', 'wheel_fr'), ('wheel_rl', 'wheel_rr')):
    done[left].data.transform(Matrix.Translation(-hubs[left][0]))
    h = hubs[left][0] - Vector((0, 0, ground))
    done[left].location = h
    twin = bpy.data.objects.new(right, done[left].data)  # same mesh, turned to face the other way
    twin.location = (-h.x, h.y, h.z)
    twin.rotation_euler.z = math.pi
    bpy.context.scene.collection.objects.link(twin)

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
for o in bpy.data.objects:
    o.data.calc_loop_triangles()
    print('PART', o.name, len(o.data.loop_triangles), len(o.data.materials), [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, use_selection=True)
