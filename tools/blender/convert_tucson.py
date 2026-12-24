"""Convert the downloaded Hyundai Tucson GT .blend into the game's normalised car GLB.

  blender -b --factory-startup -Y "HYUNDAI TUCSON GT.blend" -P tools/blender/convert_tucson.py -- out.glb

(-Y: never run scripts stored in a downloaded file.)
The body is one mesh of 570,000 triangles. It is split by material, pieces that cannot be seen from
outside are dropped, and each material is simplified to a triangle budget.

Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from collections import Counter, defaultdict
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

out = sys.argv[sys.argv.index('--') + 1]


def mat(name, color, metal=0.0, rough=0.5, coat=0.0, emit=None):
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
    return m


# kind: (material, triangle budget)
KINDS = {
    'body': (mat('tuc_body', (0.33, 0.35, 0.37), 0.4, 0.3, coat=1), 34000),
    'gloss': (mat('tuc_gloss', (0.008, 0.008, 0.009), 0.2, 0.14), 22000),
    'trim': (mat('tuc_trim', (0.012, 0.012, 0.013), 0.1, 0.42), 26000),
    'black': (mat('tuc_black', (0.01, 0.01, 0.01), 0, 0.85), 2500),
    'window': (mat('tuc_window', (0.008, 0.009, 0.011), 0.2, 0.06), 3500),
    'chrome': (mat('tuc_chrome', (0.65, 0.65, 0.67), 1, 0.15), 4000),
    'letters': (mat('tuc_letters', (0.015, 0.015, 0.016), 0.3, 0.3), 4500),
    'red': (mat('tuc_red', (0.6, 0.01, 0.01), 0.1, 0.3), 1200),
    'red_letters': (mat('tuc_red_letters', (0.6, 0.01, 0.01), 0.1, 0.3), 1000),
    'amber': (mat('tuc_signal', (0.9, 0.3, 0.01), 0, 0.3), 800),
    'head': (mat('tuc_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)), 1600),
    'tail': (mat('tuc_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)), 5000),
    'reverse': (mat('tuc_reverse', (0.75, 0.75, 0.75), 0.2, 0.2), 500),
    'plate': (mat('tuc_plate', (0.015, 0.015, 0.016), 0.2, 0.3), 500),
    'plate_text': (mat('tuc_plate_text', (0.8, 0.8, 0.8), 0.2, 0.4), 1300),
    'tyre': (mat('tuc_tyre', (0.016, 0.016, 0.016), 0, 0.88), 5000),
    'rim': (mat('tuc_rim', (0.09, 0.09, 0.095), 0.75, 0.3), 7000),
    'logo': (mat('tuc_logo', (0.65, 0.65, 0.67), 1, 0.25), 300),
    'disc': (mat('tuc_disc', (0.35, 0.35, 0.36), 0.8, 0.35), 900),
}
RULES = {
    'body': 'body', 'black_shiny.001': 'gloss', 'Material.026': 'gloss', 'Material.028': 'gloss', 'silver.001': 'trim', 'black.001': 'black',
    'd_glass.001': 'window', 'chrome.001': 'chrome', 'lights.001': 'head', 'r_lights.001': 'tail', 'r_glass.001': 'tail', 'red_bump.001': 'tail',
    'glass_bump.001': 'reverse', 'Material.027': 'amber',
    'Material.010': 'letters', 'Material.014': 'letters', 'Material.018': 'letters', 'Material.024': 'letters', 'Material.025': 'letters',  # HYUNDAI, Tucson, G
    'Material.011': 'red_letters', 'Material.015': 'red_letters', 'Material.017': 'red_letters',  # T
    'Material.003': 'plate', 'Material.002': 'plate_text',
    'Material.008': 'rim', 'Material.009': 'tyre', 'Material.021': 'logo', 'plaquette de frein.001': 'disc', 'visse.001': 'rim', 'Material.022': 'red',
}  # Not used: the fully transparent covers (glass.001, Material.023) and the interior behind the black windows
# The file has the front at +Y; after the half turn below, its -X side is the car's left
BODY, PLATES = 'black_shiny_06_black_shiny_0', ('Plane.001', 'Plane.002', 'Text.001', 'Text.002')
WHEELS = {'wheels3.007': 'wheel_fl', 'wheels3.006': 'wheel_fl', 'wheels3.005': 'wheel_rl', 'wheels3.004': 'wheel_rl', 'wheels3.001': None, 'wheels3.002': None}

for o in bpy.data.objects:
    for m in list(o.modifiers):
        if m.type == 'EDGE_SPLIT':
            o.modifiers.remove(m)  # shading is redone below, on connected faces
        elif m.type == 'SUBSURF':
            m.levels = 1
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
body = bpy.data.objects[BODY]
box = [body.matrix_world @ v.co for v in body.data.vertices]
turn = Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation((0, -(min(v.y for v in box) + max(v.y for v in box)) / 2, 0))


def load(name):
    o = bpy.data.objects[name]
    bm = bmesh.new()
    bm.from_mesh(o.evaluated_get(dg).to_mesh())
    bm.transform(turn @ o.matrix_world)
    if o.matrix_world.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for uv in list(bm.loops.layers.uv.values()):
        bm.loops.layers.uv.remove(uv)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    return bm, [RULES.get(s.material.name) for s in o.material_slots]


def hidden(bm, kinds):
    """Faces of the pieces that parallel rays from all around never reach."""
    piece, n = [-1] * len(bm.faces), 0
    for f in bm.faces:
        if piece[f.index] < 0:
            piece[f.index], stack = n, [f]
            while stack:
                g = stack.pop()
                for h in {h for e in g.edges for h in e.link_faces if piece[h.index] < 0 and h.material_index == f.material_index}:
                    piece[h.index] = n
                    stack.append(h)
            n += 1
    solid = [f for f in bm.faces if kinds[f.material_index]]
    bvh, seen = BVHTree.FromPolygons([v.co for v in bm.verts], [[v.index for v in f.verts] for f in solid]), Counter()
    for d in ((0, -1, 0), (0, 1, 0), (1, 0, 0), (-1, 0, 0), (0, 0, 1), (1, -1, .7), (-1, -1, .7), (1, 1, .7), (-1, 1, .7), (1, -1, -.15), (-1, 1, -.15), (0, -1, .6), (0, 1, .6)):
        d = Vector(d).normalized()
        q = d.to_track_quat('Z', 'Y')
        for a in range(-180, 181):
            for b in range(-180 if d.z == 1 else -80, 181 if d.z == 1 else 81):
                hit = bvh.ray_cast(Vector((0, 0, .95)) + q @ Vector((a * .0155, b * .0155, 9)), -d)
                if hit[2] is not None:
                    seen[piece[solid[hit[2]].index]] += 1
    return {f.index for f in bm.faces if not seen[piece[f.index]]}


sets = defaultdict(list)  # (group, kind) -> [(bmesh, faces)]
for name, group in {BODY: 'body', **{p: 'body' for p in PLATES}, **WHEELS}.items():
    bm, kinds = load(name)
    bm.verts.index_update()
    drop = hidden(bm, kinds) if name == BODY else ()
    by_kind = defaultdict(list)
    for f in bm.faces:
        kind = kinds[f.material_index]
        g = 'body' if kind == 'red' and name in WHEELS else group  # the calipers do not turn
        if kind and g and f.index not in drop:
            by_kind[g, kind].append(f)
    for key, faces in by_kind.items():
        sets[key].append((bm, faces))

groups = defaultdict(list)
for (group, kind), parts in sets.items():
    material, budget = KINDS[kind]
    new = bmesh.new()
    for bm, faces in parts:
        vmap = {}
        for f in faces:
            vs = [vmap.get(v) or vmap.setdefault(v, new.verts.new(v.co)) for v in f.verts]
            try:
                new.faces.new(vs)
            except ValueError:
                pass  # the same triangle twice
    n = len(new.faces)
    me = bpy.data.meshes.new(f'{group}|{kind}')
    new.to_mesh(me)
    new.free()
    me.materials.append(material)
    part = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(part)
    if budget < .95 * n:
        part.modifiers.new('d', 'DECIMATE').ratio = budget / n
    groups[group].append(part)
    print('KIND', group, kind, n, '->', min(n, budget))

keep = {p for g in groups.values() for p in g}
for o in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(o)

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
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
ground = min(bounds(done[w], 2)[0] for w in ('wheel_fl', 'wheel_rl'))
done['body'].data.transform(Matrix.Translation((0, 0, -ground)))
for name in ('wheel_fl', 'wheel_rl'):
    o = done[name]
    hub = Vector([sum(bounds(o, i)) / 2 for i in range(3)])
    o.data.transform(Matrix.Translation(-hub))
    o.location = hub - Vector((0, 0, ground))
    twin = bpy.data.objects.new(name[:-1] + 'r', o.data)  # same mesh, turned to face the other way
    twin.location = (-o.location.x, o.location.y, o.location.z)
    twin.rotation_euler.z = math.pi
    bpy.context.scene.collection.objects.link(twin)

for o in bpy.data.objects:
    o.data.calc_loop_triangles()
    print('PART', o.name, len(o.data.loop_triangles), len(o.data.materials), [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, use_selection=True)
