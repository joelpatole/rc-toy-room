"""Convert the downloaded Toyota Hilux .stl into the game's normalised car GLB.

  blender -b --factory-startup -P tools/blender/convert_hilux.py -- hilux.stl out.glb

An STL has no materials or parts, only triangles. The connected pieces of the mesh happen to be the
real panels, windows and lamps, so each piece gets a material: by its number in the file (PIECES),
by where it sits (wheels, lettering, inside the headlights), or black trim. Pieces that cannot be
seen from outside are dropped.

Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from collections import Counter, defaultdict
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath=src)
source = bpy.context.selected_objects[0]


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
    'body': mat('hilux_body', (0.75, 0.75, 0.73), 0.3, 0.3, coat=1),
    'black': mat('hilux_black', (0.014, 0.014, 0.015), 0.1, 0.5),
    'skid': mat('hilux_skid', (0.2, 0.2, 0.21), 0.6, 0.4),
    'window': mat('hilux_window', (0.008, 0.009, 0.011), 0.2, 0.06),
    'chrome': mat('hilux_chrome', (0.65, 0.65, 0.67), 1, 0.18),
    'lens': mat('hilux_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.2),
    'amber': mat('hilux_signal', (0.9, 0.3, 0.01), 0, 0.3),
    'head': mat('hilux_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('hilux_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'reverse': mat('hilux_reverse', (0.75, 0.75, 0.75), 0.2, 0.2),
    'tyre': mat('hilux_tyre', (0.018, 0.018, 0.018), 0, 0.88),
    'rim': mat('hilux_rim', (0.02, 0.02, 0.022), 0.6, 0.35),
    'face': mat('hilux_rim_face', (0.72, 0.72, 0.74), 0.55, 0.3),
    'disc': mat('hilux_disc', (0.2, 0.2, 0.2), 0.6, 0.45),
    'caliper': mat('hilux_caliper', (0.5, 0.01, 0.01), 0.1, 0.35),
}
M['letters'] = M['chrome']
PIECES = {k: kind for kind, ids in {
    'body': (54, 55, 118, 119, 117, 121, 139, 140, 541, 542, 544, 562, 563, 564, 565, 566, 567, 568, 577, 578, 579, 580, 581, 588, 708, 709, 714, 715, 737),
    'window': (103, 104, 105, 106, 107, 108), 'skid': (730,), 'chrome': (0, 1, 2, 3, 4, 5, 152, 175, 176, 543, 546), 'amber': (109, 110),
    'lens': (759, 760), 'head': (451, 452, 555, 561), 'tail': (153, 439, 440, 595, 596), 'reverse': (593, 594), 'black': (508, 509, 510),
}.items() for k in ids}
BUDGET = {'body': 30000, 'black': 15000, 'skid': 700, 'chrome': 3500, 'head': 700, 'tail': 1500, 'tyre': 1100, 'rim': 1700, 'face': 1100, 'disc': 500, 'caliper': 600}

# ── Pieces ──
bm = bmesh.new()
bm.from_mesh(source.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
bm.faces.ensure_lookup_table()
piece, boxes = [-1] * len(bm.faces), []
for f in bm.faces:
    if piece[f.index] >= 0:
        continue
    piece[f.index] = len(boxes)
    stack, lo, hi = [f], Vector((1e9,) * 3), Vector((-1e9,) * 3)
    while stack:
        g = stack.pop()
        for v in g.verts:
            lo, hi = Vector(map(min, lo, v.co)), Vector(map(max, hi, v.co))
        for h in {h for e in g.edges for h in e.link_faces if piece[h.index] < 0}:
            piece[h.index] = len(boxes)
            stack.append(h)
    boxes.append((lo, hi))
LO, HI = (Vector([fn(b[k][i] for b in boxes) for i in range(3)]) for k, fn in ((0, min), (1, max)))
MID, SCALE = (LO + HI) / 2, 5.325 / (HI.y - LO.y)

# ── Which pieces can be seen? Parallel rays from all around ──
bvh, seen = BVHTree.FromBMesh(bm), Counter()
for d in ((0, -1, 0), (0, 1, 0), (1, 0, 0), (-1, 0, 0), (0, 0, 1), (1, -1, .7), (-1, -1, .7), (1, 1, .7), (-1, 1, .7), (1, -1, -.15), (1, 1, -.15), (0, -1, .6), (0, 1, .6)):
    d = Vector(d).normalized()
    q = d.to_track_quat('Z', 'Y')
    for a in range(-180, 180):
        for b in range(-180 if d.z == 1 else -80, 180 if d.z == 1 else 80):
            hit = bvh.ray_cast(MID + q @ Vector((a * .65, b * .65, 300)), -d)
            if hit[2] is not None:
                seen[piece[hit[2]]] += 1

# ── Wheels: everything centred on a tyre turns with it ──
tyres = {}
for k, (lo, hi) in enumerate(boxes):
    s = hi - lo
    if abs(s.y - s.z) < 0.5 and s.y > 25 and lo.z < 1:
        tyres[('f' if (lo + hi).y / 2 < MID.y else 'r') + ('l' if (lo + hi).x / 2 > MID.x else 'r')] = k
print('TYRES', tyres)


def classify(k):
    """-> (group, material) or None to drop the piece."""
    lo, hi = boxes[k]
    mid, size = (lo + hi) / 2, hi - lo
    for pos, t in tyres.items():
        a, b = boxes[t]
        hub, r = (a + b) / 2, (b.z - a.z) / 2
        if not (lo.x > a.x - 1 and hi.x < b.x + 1 and lo.y > a.y - .1 and hi.y < b.y + .1 and lo.z > a.z - .1 and hi.z < b.z + .1):
            continue
        off = math.hypot(mid.y - hub.y, mid.z - hub.z) / r
        valve = off > .55 and max(size.y, size.z) < .12 * r
        turns = off < .1 or valve or (off < .4 and max(size.y, size.z) < .16 * r)
        if not turns:
            return ('body', 'caliper' if seen[k] else None)
        if pos[1] == 'r':
            return None  # the right-hand wheels are made from the left ones
        if k == t:
            return ('wheel_' + pos, 'tyre')
        if not seen[k]:
            return None
        if max(size.y, size.z) < .5 * r:
            return ('wheel_' + pos, 'black' if off < .1 or valve else 'chrome')
        outer = hi.x > b.x - .13 * r
        return ('wheel_' + pos, 'face' if outer and size.x < .1 * r else 'rim' if outer or size.x > .25 * r else 'disc')
    if k in PIECES:
        return ('body', PIECES[k])
    for lens in (759, 760):  # reflectors and lamps behind the clear headlight cover
        a, b = boxes[lens]
        if all(lo[i] > a[i] - .6 and hi[i] < b[i] + .6 for i in range(3)):
            return ('body', 'chrome')
    if lo.y > MID.y and size.x < 4 and size.z < 4 and size.y < .3 and hi.y > LO.y + .97 * (HI.y - LO.y) and mid.z > 38 and abs(mid.x - MID.x) < 26:
        return ('body', 'letters')  # TOYOTA and HILUX on the tailgate
    return ('body', 'black') if seen[k] > 1 else None


faces = defaultdict(list)
for f in bm.faces:
    faces[piece[f.index]].append(f)
sets = defaultdict(list)
for k in range(len(boxes)):
    c = classify(k)
    if c and c[1]:
        sets[c].append(k)

FIX = Matrix.Scale(SCALE, 4) @ Matrix.Translation((-MID.x, -MID.y, 0))
groups = defaultdict(list)
for (group, kind), ks in sets.items():
    me = bpy.data.meshes.new(f'{group}|{kind}')
    new, vmap = bmesh.new(), {}
    for k in ks:
        for f in faces[k]:
            vs = [vmap.get(v) or vmap.setdefault(v, new.verts.new(FIX @ v.co)) for v in f.verts]
            try:
                new.faces.new(vs)
            except ValueError:
                pass  # the same triangle twice
    bmesh.ops.recalc_face_normals(new, faces=new.faces)
    if kind == 'letters':  # stand clear of the simplified panel behind them
        bmesh.ops.translate(new, verts=new.verts, vec=(0, .008, 0))
    n = len(new.faces)
    new.to_mesh(me)
    new.free()
    me.materials.append(M[kind])
    part = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(part)
    ratio = BUDGET.get(kind, 1500) / n
    if ratio < .95:
        part.modifiers.new('d', 'DECIMATE').ratio = ratio
    groups[group].append(part)
    print('KIND', group, kind, len(ks), n)
bpy.data.objects.remove(source)

bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
done = {}
for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    done[name] = o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
for pos in ('fl', 'rl'):
    a, b = boxes[tyres[pos]]
    hub, o = FIX @ ((a + b) / 2), done['wheel_' + pos]
    o.data.transform(Matrix.Translation(-hub))
    o.location = hub
    twin = bpy.data.objects.new(f'wheel_{pos[0]}r', o.data)  # same mesh, turned to face the other way
    twin.location = (-hub.x, hub.y, hub.z)
    twin.rotation_euler.z = math.pi
    bpy.context.scene.collection.objects.link(twin)

for o in bpy.data.objects:
    o.data.calc_loop_triangles()
    print('PART', o.name, len(o.data.loop_triangles), len(o.data.materials), [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, use_selection=True)
