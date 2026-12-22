"""Models the treasure-hunt items and map scenery from scratch.

  blender -b --factory-startup -P tools/blender/build_models.py -- public/models

Writes treasures.glb and scenery.glb; every top-level node is one model,
standing on y = 0 and centred on its footprint.
"""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix, noise

OUT = sys.argv[sys.argv.index('--') + 1:][0]
PI = math.pi
_mats, _parts = {}, []


def C(hexcol, rough=0.5, metal=0.0, emit=0.0, alpha=1.0):
    key = (hexcol, rough, metal, emit, alpha)
    if key in _mats:
        return _mats[key]
    rgb = [int(hexcol[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    m = bpy.data.materials.new('m_' + hexcol[1:])
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin, 1)
        b.inputs['Emission Strength'].default_value = emit
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    _mats[key] = m
    return m


GOLD = lambda: C('#ffc62e', 0.24, 0.85)
STEEL = lambda: C('#b9c0c9', 0.28, 0.85)
DARK = lambda: C('#20242c', 0.5)
WOOD = lambda: C('#8a5a33', 0.75)


def add(mesh_or_bm, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True):
    if isinstance(mesh_or_bm, bmesh.types.BMesh):
        me = bpy.data.meshes.new('p')
        mesh_or_bm.to_mesh(me)
        mesh_or_bm.free()
    else:
        me = mesh_or_bm
    s = scale if hasattr(scale, '__len__') else (scale,) * 3
    M = Matrix.Translation(loc) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X')) @ Matrix.Diagonal((*s, 1))
    me.transform(M)
    if M.determinant() < 0:
        me.flip_normals()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(mat)
    o = bpy.data.objects.new('p', me)
    bpy.context.scene.collection.objects.link(o)
    _parts.append(o)
    return o


def box(mat, size, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.06):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(size) * bevel * 2, segments=2, affect='EDGES', profile=0.5)
    return add(bm, mat, loc, rot, smooth=False)


def ball(mat, r, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), seg=20):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2 + 2), radius=r)
    return add(bm, mat, loc, rot, scale)


def cyl(mat, r, h, loc=(0, 0, 0), rot=(0, 0, 0), r2=None, seg=20, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    return add(bm, mat, loc, rot, smooth=smooth)


def lathe(mat, prof, loc=(0, 0, 0), rot=(0, 0, 0), seg=28, scale=(1, 1, 1), wobble=None):
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        ring = []
        for i in range(seg):
            a = i / seg * 2 * PI
            k = wobble(a, z) if wobble else 1
            ring.append(bm.verts.new((math.cos(a) * r * k, math.sin(a) * r * k, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(bm, mat, loc, rot, scale)


def tube(mat, pts, r, seg=10, closed=False, caps=True):
    """Round tube through 3D points; r is a number or a function of t in 0..1."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    bm = bmesh.new()
    rings = []
    s = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i else pts[0]
        b = pts[(i + 1) % n] if closed or i < n - 1 else pts[-1]
        t = (b - a).normalized()
        # carry the frame along the curve so rings never twist against each other
        s = t.cross(Vector((0, 0, 1)) if abs(t.z) < 0.95 else Vector((1, 0, 0))) if s is None else s - t * s.dot(t)
        s.normalize()
        u = s.cross(t)
        rr = r(i / max(1, n - 1)) if callable(r) else r
        rings.append([bm.verts.new(p + s * math.cos(k / seg * 2 * PI) * rr + u * math.sin(k / seg * 2 * PI) * rr) for k in range(seg)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if not closed and caps:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(bm, mat)


def torus(mat, R, r, loc=(0, 0, 0), rot=(0, 0, 0), arc=2 * PI, seg=32):
    full = arc > 2 * PI - 1e-4
    n = seg if full else max(6, int(seg * arc / (2 * PI)))
    pts = [(math.cos(arc * i / n) * R, math.sin(arc * i / n) * R, 0) for i in range(n if full else n + 1)]
    o = tube(mat, pts, r, closed=full)
    o.data.transform(Matrix.Translation(loc) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return o


def extrude(mat, outline, depth, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, smooth=False):
    """Extrude a 2D outline (x, z) along y, centred."""
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, -depth / 2, z)) for x, z in outline])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, depth, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.y - e.verts[1].co.y) < 1e-6], offset=bevel, segments=2, affect='EDGES')
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return add(bm, mat, loc, rot, smooth=smooth)


def ico(mat, r, loc, scale=(1, 1, 1), sub=2, rough=0.0, seed=0, smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    if rough:
        for v in bm.verts:
            v.co *= 1 + rough * noise.noise(v.co / r * 1.3 + Vector((seed * 7.1, seed * 3.3, seed)))
    return add(bm, mat, loc, scale=scale, smooth=smooth)


FINISHED = []


def finish(name, ground=True):
    global _parts
    bpy.ops.object.select_all(action='DESELECT')
    for o in _parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = _parts[0]
    if len(_parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    if ground:
        lo = [min(v.co[i] for v in o.data.vertices) for i in range(3)]
        hi = [max(v.co[i] for v in o.data.vertices) for i in range(3)]
        o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    _parts = []
    FINISHED.append(o)


def export(fname):
    bpy.ops.object.select_all(action='DESELECT')
    for o in FINISHED:
        o.select_set(True)
    path = os.path.join(OUT, fname)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_texcoords=False)
    print('WROTE', fname, len(FINISHED), 'models', sum(len(o.data.polygons) for o in FINISHED), 'faces', os.path.getsize(path) // 1024, 'KB')
    for o in FINISHED:
        o.hide_render = True
    FINISHED.clear()


def circle_pts(r, n, a0=0.0, arc=2 * PI):
    return [(math.cos(a0 + arc * i / n) * r, math.sin(a0 + arc * i / n) * r) for i in range(n)]


# ───────────────────────────── treasures (about 1 unit tall) ─────────────────────────────

def key():
    g = GOLD()
    torus(g, 0.2, 0.055, (0, 0, 0.8), (PI / 2, 0, 0))
    ball(C('#e11d48', 0.15, 0.2), 0.09, (0, 0, 0.8))
    cyl(g, 0.05, 0.6, (0, 0, 0.3))
    torus(g, 0.06, 0.03, (0, 0, 0.56))
    for z, w in ((0.06, 0.2), (0.2, 0.15)):
        box(g, (w, 0.07, 0.08), (w / 2 + 0.02, 0, z))


def crown():
    g = GOLD()
    lathe(g, [(0.42, 0), (0.44, 0.06), (0.4, 0.12), (0.4, 0.3), (0.37, 0.3), (0.37, 0), (0.42, 0)])
    for i in range(6):
        a = i / 6 * 2 * PI
        x, y = math.cos(a) * 0.4, math.sin(a) * 0.4
        cyl(g, 0.17, 0.36, (x, y, 0.44), r2=0.02, seg=4, rot=(0, 0, a), smooth=False).data.transform(Matrix.Identity(4))
        ball(C(['#e11d48', '#2563eb', '#16a34a'][i % 3], 0.1, 0.1), 0.06, (x * 1.02, y * 1.02, 0.64))
        ball(C(['#2563eb', '#16a34a', '#e11d48'][i % 3], 0.1, 0.1), 0.05, (x * 1.05, y * 1.05, 0.17))
    ball(C('#9f1239', 0.9), 0.35, (0, 0, 0.2), (1, 1, 0.75))


def chest():
    w, b, g = C('#7b4a24', 0.7), C('#5a3417', 0.75), GOLD()
    box(w, (1.0, 0.62, 0.42), (0, 0, 0.21), bevel=0.03)
    lid = [(math.cos(a) * 0.31, math.sin(a) * 0.26) for a in [PI * i / 10 for i in range(11)]]
    extrude(w, [(x, z) for x, z in lid], 1.0, (0, -0.12, 0.5), (0.55, 0, PI / 2))
    for x in (-0.42, 0, 0.42):
        box(g, (0.07, 0.65, 0.45), (x, 0, 0.21), bevel=0.02)
    box(g, (0.18, 0.05, 0.2), (0, 0.33, 0.36))
    rnd = random.Random(3)
    for i in range(26):
        cyl(g, 0.07, 0.02, (rnd.uniform(-0.4, 0.4), rnd.uniform(-0.18, 0.22), 0.42 + rnd.random() * 0.1), (rnd.uniform(-0.6, 0.6), rnd.uniform(-0.6, 0.6), 0), seg=12)
    ico(C('#e11d48', 0.08, 0.1), 0.08, (-0.2, 0.1, 0.55), sub=1)
    ico(C('#22d3ee', 0.08, 0.1), 0.08, (0.22, 0.08, 0.54), sub=1)


def compass():
    g = GOLD()
    lathe(g, [(0, 0), (0.42, 0), (0.46, 0.05), (0.46, 0.14), (0.42, 0.17), (0.4, 0.13), (0, 0.13)], rot=(PI / 2.6, 0, 0))
    M = Matrix.Rotation(PI / 2.6, 4, 'X')
    face = cyl(C('#fef6dd', 0.6), 0.4, 0.01, (0, 0, 0.137))
    n1 = extrude(C('#dc2626', 0.4), [(-0.06, 0), (0, 0.33), (0.06, 0)], 0.015, (0, 0, 0.155), (-PI / 2, 0, 0.5))
    n2 = extrude(C('#1f2937', 0.4), [(-0.06, 0), (0.06, 0), (0, -0.33)], 0.015, (0, 0, 0.155), (-PI / 2, 0, 0.5))
    pin = ball(g, 0.04, (0, 0, 0.17))
    ring = torus(g, 0.08, 0.025, (0, 0.53, 0.08))
    for o in (face, n1, n2, pin, ring):
        o.data.transform(M)
    for i in range(12):
        a = i / 12 * 2 * PI
        t = box(DARK(), (0.02, 0.06, 0.012), (math.cos(a) * 0.35, math.sin(a) * 0.35, 0.146), (0, 0, a + PI / 2), 0)
        t.data.transform(M)


def duck():
    y, o = C('#ffd21f', 0.3), C('#f97316', 0.35)
    ball(y, 0.36, (0, 0, 0.3), (1.2, 0.95, 0.82))
    ball(y, 0.2, (-0.38, 0, 0.42), (1.1, 0.8, 0.7), (0, 0.7, 0))
    ball(y, 0.24, (0.24, 0, 0.72))
    ball(o, 0.12, (0.5, 0, 0.69), (1.1, 1, 0.42))
    for s in (-1, 1):
        ball(C('#ffffff', 0.2), 0.055, (0.4, s * 0.11, 0.79))
        ball(DARK(), 0.033, (0.44, s * 0.12, 0.8))
        ball(y, 0.2, (-0.05, s * 0.32, 0.34), (1.3, 0.4, 0.75), (0, -0.2, 0))


def magnifier():
    torus(GOLD(), 0.3, 0.05, (0, 0, 0.7), (PI / 2, 0, 0))
    cyl(C('#bfe8ff', 0.02, 0, 0, 0.4), 0.29, 0.03, (0, 0, 0.7), (PI / 2, 0, 0), seg=32)
    cyl(STEEL(), 0.05, 0.1, (0, 0, 0.36))
    lathe(C('#7c2d12', 0.4), [(0, 0), (0.05, 0), (0.075, 0.05), (0.06, 0.3), (0, 0.33)])


def gem():
    m = C('#22d3ee', 0.03, 0.15, 0.25)
    bm = bmesh.new()
    rings = [(0.0, 0.0), (0.45, 0.48), (0.45, 0.52), (0.28, 0.74)]
    rs = []
    for k, (r, z) in enumerate(rings):
        rs.append([bm.verts.new((math.cos((i + (0.5 if k == 3 else 0)) / 8 * 2 * PI) * r, math.sin((i + (0.5 if k == 3 else 0)) / 8 * 2 * PI) * r, z)) for i in range(8 if r else 1)])
    for i in range(8):
        j = (i + 1) % 8
        bm.faces.new((rs[0][0], rs[1][j], rs[1][i]))
        bm.faces.new((rs[1][i], rs[1][j], rs[2][j], rs[2][i]))
        bm.faces.new((rs[2][i], rs[2][j], rs[3][i]))
        bm.faces.new((rs[2][j], rs[3][j], rs[3][i]))
    bm.faces.new(rs[3])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    add(bm, m, smooth=False)


def rocket():
    w, r = C('#f1f5f9', 0.3), C('#dc2626', 0.3)
    lathe(w, [(0.14, 0.12), (0.2, 0.3), (0.21, 0.5), (0.16, 0.74), (0.13, 0.8)])
    lathe(r, [(0.13, 0.8), (0.07, 0.93), (0, 1.02)])
    lathe(DARK(), [(0, 0.12), (0.14, 0.12), (0.11, 0.04), (0, 0.04)])
    torus(STEEL(), 0.075, 0.02, (0, -0.2, 0.58), (PI / 2, 0, 0))
    ball(C('#38bdf8', 0.05), 0.07, (0, -0.17, 0.58), (1, 0.6, 1))
    for i in range(3):
        extrude(r, [(0.14, 0.36), (0.36, 0.06), (0.34, 0.0), (0.12, 0.14)], 0.04, rot=(0, 0, i / 3 * 2 * PI + PI / 2))


def dino():
    g, d = C('#4ade80', 0.45), C('#15803d', 0.5)
    ball(g, 0.27, (0, 0, 0.38), (1.15, 0.85, 1.05))
    tube(g, [(-0.15, 0, 0.35), (-0.4, 0, 0.22), (-0.62, 0.05, 0.12), (-0.78, 0.14, 0.12)], lambda t: 0.19 * (1 - t) + 0.02)
    tube(g, [(0.1, 0, 0.5), (0.2, 0, 0.68), (0.27, 0, 0.8)], lambda t: 0.17 - 0.04 * t)
    ball(g, 0.18, (0.36, 0, 0.87), (1.3, 0.9, 0.85))
    ball(C('#bbf7d0', 0.5), 0.2, (0.09, 0, 0.36), (1, 0.8, 1.1))
    for s in (-1, 1):
        ball(C('#ffffff', 0.2), 0.045, (0.4, s * 0.13, 0.96))
        ball(DARK(), 0.026, (0.43, s * 0.145, 0.97))
        tube(g, [(0.0, s * 0.17, 0.25), (0.04, s * 0.19, 0.03)], 0.09)
        ball(g, 0.1, (0.09, s * 0.19, 0.05), (1.3, 1, 0.5))
        tube(g, [(0.2, s * 0.16, 0.5), (0.34, s * 0.17, 0.46)], 0.04)
    for i, (x, z) in enumerate([(0.17, 0.9), (0.03, 0.78), (-0.12, 0.68), (-0.28, 0.52), (-0.44, 0.38), (-0.58, 0.28)]):
        cyl(d, 0.08 - i * 0.006, 0.15 - i * 0.012, (x, 0, z), (0, -0.5, 0), r2=0, seg=4)


def robot():
    t, o = C('#14b8a6', 0.35, 0.3), C('#f59e0b', 0.4, 0.2)
    box(t, (0.44, 0.32, 0.38), (0, 0, 0.42))
    box(t, (0.36, 0.28, 0.26), (0, 0, 0.78))
    cyl(STEEL(), 0.07, 0.06, (0, 0, 0.63))
    cyl(STEEL(), 0.012, 0.12, (0, 0, 0.96))
    ball(C('#ef4444', 0.3, 0, 1.0), 0.04, (0, 0, 1.03))
    for s in (-1, 1):
        ball(C('#fef9c3', 0.2, 0, 1.0), 0.05, (s * 0.08, -0.14, 0.81))
        tube(STEEL(), [(s * 0.22, 0, 0.52), (s * 0.34, -0.03, 0.45), (s * 0.34, -0.12, 0.33)], 0.035)
        torus(o, 0.05, 0.022, (s * 0.34, -0.14, 0.3), (0, 0, 0))
        cyl(STEEL(), 0.045, 0.14, (s * 0.12, 0, 0.18))
        box(o, (0.17, 0.28, 0.11), (s * 0.12, -0.03, 0.055))
    box(DARK(), (0.2, 0.02, 0.03), (0, -0.145, 0.71), bevel=0)
    for i, c in enumerate(('#ef4444', '#facc15', '#22c55e')):
        ball(C(c, 0.3, 0, 0.6), 0.03, (-0.1 + i * 0.1, -0.165, 0.48))


def watch():
    g = GOLD()
    lathe(g, [(0, 0), (0.36, 0), (0.42, 0.05), (0.42, 0.11), (0.36, 0.15), (0, 0.13)], (0, 0.07, 0.45), (PI / 2, 0, 0))
    cyl(C('#fffbeb', 0.5), 0.35, 0.01, (0, -0.08, 0.45), (PI / 2, 0, 0), seg=32)
    for i in range(12):
        a = i / 12 * 2 * PI
        box(DARK(), (0.025, 0.012, 0.07), (math.sin(a) * 0.29, -0.088, 0.45 + math.cos(a) * 0.29), (0, a, 0), 0)
    box(DARK(), (0.035, 0.012, 0.2), (0.07, -0.095, 0.5), (0, 0.95, 0), 0)
    box(DARK(), (0.025, 0.012, 0.27), (-0.06, -0.1, 0.56), (0, -0.5, 0), 0)
    cyl(g, 0.045, 0.1, (0, 0, 0.91))
    torus(g, 0.085, 0.02, (0, 0, 1.02), (PI / 2, 0, 0))


def acorn():
    lathe(C('#c98a3a', 0.35), [(0, 0), (0.05, 0.03), (0.22, 0.2), (0.3, 0.42), (0.29, 0.55), (0, 0.56)])
    lathe(C('#6b3f1d', 0.9), [(0.27, 0.5), (0.36, 0.53), (0.35, 0.65), (0.24, 0.76), (0.06, 0.82), (0, 0.83)], wobble=lambda a, z: 1 + 0.035 * math.sin(a * 14 + z * 40))
    tube(C('#6b3f1d', 0.9), [(0, 0, 0.8), (0.02, 0, 0.92), (0.07, 0, 1.0)], 0.035)


def horseshoe():
    m = STEEL()
    outer = [(math.cos(a) * 0.42, 0.5 - math.sin(a) * 0.46) for a in [PI * (-0.12 + 1.24 * i / 24) for i in range(25)]]
    inner = [(math.cos(a) * 0.26, 0.5 - math.sin(a) * 0.3) for a in [PI * (-0.14 + 1.28 * i / 24) for i in range(25)]]
    bm = bmesh.new()
    rows = [[bm.verts.new((x, y, z)) for x, z in line] for line in (outer, inner) for y in (-0.05, 0.05)]
    of, ob, inf, inb = rows
    for i in range(24):
        for a, b in ((of, ob), (ob, inb), (inb, inf), (inf, of)):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    for i in (0, 24):
        bm.faces.new((of[i], ob[i], inb[i], inf[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    add(bm, m, smooth=False)
    for i in range(7):
        a = PI * (0.02 + 0.96 * i / 6)
        ball(DARK(), 0.03, (math.cos(a) * 0.34, -0.05, 0.5 - math.sin(a) * 0.38), (1, 0.5, 1), seg=10)


def coin():
    g = GOLD()
    lathe(g, [(0, 0), (0.45, 0), (0.48, 0.03), (0.48, 0.09), (0.45, 0.12), (0.4, 0.12), (0.38, 0.09), (0, 0.09)], (0, 0.06, 0.48), (PI / 2, 0, 0), seg=40)
    star = []
    for i in range(10):
        a, r = i / 10 * 2 * PI + PI / 2, 0.25 if i % 2 == 0 else 0.11
        star.append((math.cos(a) * r, math.sin(a) * r))
    extrude(C('#fff0a8', 0.2, 0.8), star, 0.16, (0, 0, 0.48))


def lantern():
    d = C('#374151', 0.4, 0.6)
    cyl(d, 0.26, 0.09, (0, 0, 0.045), r2=0.22)
    cyl(C('#ffe9a8', 0.1, 0, 0, 0.35), 0.18, 0.42, (0, 0, 0.3))
    lathe(C('#ff9d2e', 0.4, 0, 2.5), [(0, 0.12), (0.07, 0.2), (0.05, 0.3), (0, 0.42)])
    for i in range(4):
        a = i / 4 * 2 * PI + PI / 4
        cyl(d, 0.016, 0.44, (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.3), seg=8)
    lathe(d, [(0.24, 0.51), (0.22, 0.56), (0.1, 0.68), (0.06, 0.74), (0, 0.74)])
    torus(d, 0.14, 0.016, (0, 0, 0.74), (PI / 2, 0, 0), PI)


def cheese():
    y = C('#fbbf24', 0.55)
    extrude(y, [(-0.5, 0), (0.45, 0), (0.45, 0.45), (-0.5, 0.45)], 0.6, bevel=0.02)
    o = _parts[-1]
    for v in o.data.vertices:  # taper into a wedge
        v.co.y *= (v.co.x + 0.55) / 1.0
    h = C('#d97706', 0.6)
    for x, y0, z, r in ((0.2, -0.24, 0.26, 0.08), (-0.05, -0.16, 0.14, 0.05), (0.46, 0.05, 0.3, 0.09), (0.46, -0.13, 0.14, 0.05), (0.2, 0.06, 0.45, 0.09), (-0.1, 0.02, 0.45, 0.05), (0.33, -0.12, 0.45, 0.05)):
        ball(h, r, (x, y0, z), (1, 1, 1) if z < 0.4 else (1, 1, 0.12), seg=12) if z > 0.4 else ball(h, r, (x, y0, z), (0.12, 1, 1) if x > 0.4 else (1, 0.35, 1), seg=12)


def cupcake():
    lathe(C('#2dd4bf', 0.7), [(0, 0), (0.24, 0), (0.34, 0.34), (0, 0.34)], seg=40, wobble=lambda a, z: 1 + 0.05 * math.sin(a * 20))
    lathe(C('#a16207', 0.9), [(0.34, 0.33), (0.38, 0.4), (0.3, 0.48), (0, 0.5)])
    pts = [(math.cos(t * 5.5 * PI) * 0.29 * (1 - t), math.sin(t * 5.5 * PI) * 0.29 * (1 - t), 0.48 + t * 0.36) for t in [i / 60 for i in range(61)]]
    tube(C('#f9a8d4', 0.45), pts, lambda t: 0.13 - 0.07 * t)
    ball(C('#dc2626', 0.15), 0.085, (0, 0, 0.92))
    rnd = random.Random(5)
    for i in range(22):
        a, t = rnd.random() * 2 * PI, rnd.random()
        r = 0.4 * (1 - t) + 0.05
        cyl(C(['#38bdf8', '#facc15', '#ffffff', '#4ade80'][i % 4], 0.4), 0.012, 0.06, (math.cos(a) * r, math.sin(a) * r, 0.5 + t * 0.35), (rnd.random() * 3, rnd.random() * 3, 0), seg=6)


def spoon():
    g = GOLD()
    ball(g, 0.2, (0, 0, 0.8), (0.85, 0.3, 1.2))
    tube(g, [(0, 0, 0.62), (0, 0.05, 0.45), (0, 0.03, 0.2), (0, 0, 0.03)], lambda t: 0.035 + 0.025 * t)
    ball(g, 0.075, (0, 0, 0.05))


def cookie():
    b = C('#d19a55', 0.9)
    lathe(b, [(0, 0), (0.42, 0), (0.48, 0.06), (0.44, 0.13), (0, 0.16)], (0, 0.08, 0.46), (PI / 2, 0, 0), wobble=lambda a, z: 1 + 0.025 * math.sin(a * 5) + 0.015 * math.sin(a * 11))
    rnd = random.Random(9)
    for i in range(12):
        a, r = i * 2.4, 0.36 * math.sqrt((i + 0.5) / 12)
        ball(C('#3f2112', 0.4), 0.055 + rnd.random() * 0.02, (math.cos(a) * r, -0.055, 0.46 + math.sin(a) * r), (1, 0.6, 1), seg=10)


def egg():
    lathe(GOLD(), [(0, 0), (0.16, 0.03), (0.3, 0.18), (0.34, 0.36), (0.29, 0.58), (0.18, 0.76), (0.07, 0.86), (0, 0.88)], (0, 0, 0.09))
    lathe(C('#f8fafc', 0.3), [(0.12, 0), (0.24, 0), (0.12, 0.09), (0.25, 0.2), (0.22, 0.2), (0.1, 0.1), (0.12, 0)])


def teapot():
    c, b = C('#f8fafc', 0.2), C('#2563eb', 0.25)
    lathe(c, [(0, 0), (0.24, 0), (0.26, 0.04), (0.38, 0.2), (0.4, 0.34), (0.3, 0.52), (0.2, 0.58), (0, 0.58)])
    lathe(b, [(0.21, 0.575), (0.2, 0.61), (0.08, 0.67), (0, 0.67)])
    ball(b, 0.055, (0, 0, 0.71))
    tube(c, [(0.33, 0, 0.22), (0.5, 0, 0.28), (0.58, 0, 0.44), (0.68, 0, 0.56)], lambda t: 0.09 - 0.045 * t)
    torus(b, 0.17, 0.035, (-0.38, 0, 0.34), (PI / 2, PI / 2 * 0, 0))
    torus(b, 0.385, 0.018, (0, 0, 0.21))
    torus(b, 0.36, 0.018, (0, 0, 0.44))


def chili():
    tube(C('#dc2626', 0.15), [(0.02, 0, 0.84), (0.08, 0, 0.66), (0.06, 0, 0.44), (-0.04, 0, 0.22), (-0.2, 0, 0.04)], lambda t: [0.13, 0.17, 0.14, 0.09, 0.015][min(4, round(t * 4))], seg=16)
    lathe(C('#16a34a', 0.5), [(0.16, 0.8), (0.12, 0.89), (0, 0.91)], (0.01, 0, 0))
    tube(C('#16a34a', 0.5), [(0.01, 0, 0.88), (0, 0, 1.0), (-0.06, 0, 1.08)], 0.03)


def strawberry():
    lathe(C('#e11d48', 0.25), [(0, 0), (0.1, 0.05), (0.28, 0.3), (0.36, 0.55), (0.3, 0.72), (0.12, 0.78), (0, 0.76)])
    for i in range(34):
        z = 0.12 + 0.55 * ((i * 0.618) % 1)
        r = 0.1 + (z - 0.05) * 0.52 if z < 0.55 else 0.36 - (z - 0.55) * 0.3
        a = i * 2.4
        ball(C('#fde68a', 0.5), 0.018, (math.cos(a) * r, math.sin(a) * r, z), (1, 1, 1.5), seg=6)
    for i in range(7):
        a = i / 7 * 2 * PI
        ball(C('#22c55e', 0.6), 0.14, (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.78), (1.3, 0.45, 0.2), (0, 0.25, a), seg=10)
    cyl(C('#16a34a', 0.6), 0.025, 0.16, (0, 0, 0.88))


def skull():
    b = C('#f1ead6', 0.6)
    ball(b, 0.36, (0, 0.04, 0.6), (0.95, 1.1, 0.95))
    box(b, (0.36, 0.3, 0.22), (0, -0.18, 0.26), bevel=0.12)
    for s in (-1, 1):
        ball(DARK(), 0.105, (s * 0.14, -0.31, 0.56), (1, 0.5, 1.05))
        ball(b, 0.09, (s * 0.26, -0.2, 0.42))
    extrude(DARK(), [(-0.05, 0.36), (0.05, 0.36), (0, 0.46)], 0.05, (0, -0.345, 0))
    for i in range(5):
        box(C('#fffdf5', 0.4), (0.055, 0.05, 0.09), (-0.13 + i * 0.065, -0.33, 0.18), bevel=0.1)


def bottle():
    lathe(C('#34d399', 0.05, 0, 0, 0.45), [(0, 0), (0.18, 0), (0.2, 0.04), (0.2, 0.5), (0.07, 0.68), (0.07, 0.86), (0.09, 0.88), (0.09, 0.92)])
    cyl(C('#c08b52', 0.9), 0.065, 0.14, (0, 0, 0.93))
    cyl(C('#fdf0c8', 0.9), 0.09, 0.42, (0.02, 0, 0.27), (0.1, 0.12, 0))
    torus(C('#dc2626', 0.6), 0.093, 0.015, (0.02, 0, 0.27), (0.1, 0.12, 0))


def anchor():
    m = C('#475569', 0.35, 0.7)
    cyl(m, 0.05, 0.72, (0, 0, 0.44))
    torus(m, 0.09, 0.03, (0, 0, 0.9), (PI / 2, 0, 0))
    box(WOOD(), (0.46, 0.08, 0.08), (0, 0, 0.72))
    torus(m, 0.36, 0.045, (0, 0, 0.4), (PI / 2, 0, 0), PI)
    _parts[-1].data.transform(Matrix.Translation((0, 0, 0.8)) @ Matrix.Diagonal((1, 1, -1, 1)))
    _parts[-1].data.flip_normals()
    for s in (-1, 1):
        cyl(m, 0.1, 0.18, (s * 0.36, 0, 0.44), r2=0, seg=4)


def starfish():
    o = []
    for i in range(50):
        a = i / 50 * 2 * PI
        k = 0.5 + 0.5 * math.cos(5 * a)
        r = 0.17 + 0.32 * k ** 1.6
        o.append((math.sin(a) * r, 0.5 + math.cos(a) * r))
    extrude(C('#fb7185', 0.8), o, 0.14, bevel=0.03)
    for i in range(5):
        for j in range(5):
            a = i / 5 * 2 * PI
            ball(C('#ffe4e6', 0.6), 0.03 - j * 0.004, (math.sin(a) * j * 0.095, -0.075, 0.5 + math.cos(a) * j * 0.095), seg=8)


def spyglass():
    g, l = GOLD(), C('#7c2d12', 0.5)
    ax = (0, 1.0, 0)
    for r, x0, x1, m in ((0.17, 0, 0.36, l), (0.14, 0.36, 0.64, l), (0.11, 0.64, 0.92, l)):
        d = Vector((math.sin(1.0), 0, math.cos(1.0)))
        cyl(m, r, x1 - x0, d * ((x0 + x1) / 2), ax)
        for x in (x0, x1):
            cyl(g, r + 0.018, 0.05, d * x, ax)
    cyl(C('#bfe8ff', 0.02, 0.2), 0.14, 0.052, (0, 0, 0), ax)


TREASURES = [key, crown, chest, compass, duck, magnifier, gem, rocket, dino, robot, watch, acorn, horseshoe, coin, lantern, cheese, cupcake,
             spoon, cookie, egg, teapot, chili, strawberry, skull, bottle, anchor, starfish, spyglass]


# ───────────────────────────── scenery (metres) ─────────────────────────────

def palm(name, h, lean, seed):
    rnd = random.Random(seed)
    trunk = C('#9a7148', 0.95)
    pts = [Vector((lean * (i / 12) ** 1.8, 0, h * i / 12)) for i in range(13)]
    tube(trunk, pts, lambda t: 0.12 - 0.05 * t + 0.008 * math.sin(t * 60))
    for i in range(1, 12):
        torus(C('#7d5936', 0.95), 0.125 - 0.0042 * i, 0.012, pts[i], seg=12)
    top = pts[-1]
    for k in range(3):
        a = k * 2.1 + seed
        ball(C('#5b3a1e', 0.8), 0.085, top + Vector((math.cos(a) * 0.12, math.sin(a) * 0.12, -0.1)), seg=12)
    for i in range(10):
        a = i / 10 * 2 * PI + rnd.random() * 0.4
        L = h * (0.36 + rnd.random() * 0.1)
        droop = 0.55 + rnd.random() * 0.5
        bm = bmesh.new()
        rows = []
        for j in range(9):
            t = j / 8
            c = Vector((L * t, 0, L * (0.42 * t - droop * t * t)))
            w = 0.17 * h / 2.6 * math.sin(PI * min(1, 0.12 + t * 0.88)) + 0.004
            rows.append([bm.verts.new(c + Vector((0, -w, -w * 0.55))), bm.verts.new(c), bm.verts.new(c + Vector((0, w, -w * 0.55)))])
        for r1, r2 in zip(rows, rows[1:]):
            for q in range(2):
                bm.faces.new((r1[q], r2[q], r2[q + 1], r1[q + 1]))
                bm.faces.new([bm.verts.new(v.co - Vector((0, 0, 0.006))) for v in (r1[q + 1], r2[q + 1], r2[q], r1[q])])
        add(bm, C(['#3f9b3f', '#57b04a', '#2f8238'][i % 3], 0.7), top, (0, 0, a), smooth=False)
    # keep the trunk foot at the origin
    finish(name, ground=False)


def ship():
    """Beached pirate wreck, bow towards +x. The deck (z = 0.62) is flat and drivable."""
    w, d, l = C('#7a5230', 0.85), C('#50341d', 0.9), C('#a47a4b', 0.85)
    Ln, N = 5.6, 28
    def half(t):  # deck half-width along the hull, t = 0 stern … 1 bow
        return 0.95 * (0.78 + 0.22 * min(1, t / 0.3)) * (1 if t < 0.55 else math.sqrt(max(0.0, 1 - ((t - 0.55) / 0.45) ** 2.2)))
    deck = 0.62
    bm = bmesh.new()
    rows = []
    for i in range(N + 1):
        t = i / N
        x, hw = (t - 0.5) * Ln, max(0.02, half(t))
        keel = -0.12 + max(0, t - 0.7) * 1.2
        ring = []
        for k in range(-6, 7):
            f = k / 6
            ring.append(bm.verts.new((x, math.copysign(abs(f) ** 0.55, f) * hw if f else 0, keel + (deck - keel) * abs(f) ** 1.9)))
        rows.append(ring)
    for a, b in zip(rows, rows[1:]):
        for k in range(12):
            bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    bm.faces.new(rows[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    add(bm, w, smooth=False)
    # planks along the hull
    for zf in (0.45, 0.7, 0.93):
        for s in (-1, 1):
            pts = []
            for i in range(N):
                t = i / N
                keel = -0.12 + max(0, t - 0.7) * 1.2
                pts.append(((t - 0.5) * Ln, s * (zf ** (0.55 / 1.9)) * half(t) * 1.012, keel + (deck - keel) * zf))
            tube(d, pts, 0.022, seg=6)
    # deck boards
    for j in range(-9, 10):
        y = j * 0.1
        ts = [i / 60 for i in range(61) if half(i / 60) > abs(y) + 0.03]
        if len(ts) < 4:
            continue
        x0, x1 = (ts[0] - 0.5) * Ln, (ts[-1] - 0.5) * Ln
        box(l if j % 2 else C('#96704a', 0.85), (x1 - x0, 0.096, 0.03), ((x0 + x1) / 2, y, deck - 0.015), bevel=0)
    # stern cabin (drive under its balcony is not possible: solid) and mast
    box(w, (0.95, 1.36, 0.62), (-2.28, 0, deck + 0.31), bevel=0.02)
    box(l, (1.1, 1.5, 0.05), (-2.28, 0, deck + 0.645), bevel=0)
    for s in (-0.38, 0.38):
        box(C('#fde68a', 0.3, 0, 0.8), (0.02, 0.26, 0.24), (-1.8, s, deck + 0.34), bevel=0)
        box(d, (0.03, 0.02, 0.26), (-1.79, s, deck + 0.34), bevel=0)
    box(d, (0.03, 0.3, 0.46), (-1.8, 0, deck + 0.23), bevel=0)
    cyl(d, 0.075, 2.5, (0.15, 0, deck + 1.25), (0, 0.06, 0), r2=0.055)
    cyl(d, 0.035, 1.9, (0.27, 0, deck + 1.75), (PI / 2, 0, 0.15))
    # torn sail with a skull
    bm = bmesh.new()
    g = [[bm.verts.new((0.36 + 0.16 * math.sin(PI * v / 6), -0.82 + 1.64 * u / 8, deck + 1.72 - 1.05 * v / 6 * (1 - 0.3 * ((u * 3) % 5) / 5))) for v in range(7)] for u in range(9)]
    for u in range(8):
        for v in range(6):
            bm.faces.new((g[u][v], g[u + 1][v], g[u + 1][v + 1], g[u][v + 1]))
            bm.faces.new([bm.verts.new(q.co - Vector((0.008, 0, 0))) for q in (g[u][v + 1], g[u + 1][v + 1], g[u + 1][v], g[u][v])])
    add(bm, C('#e9dfc7', 0.95), smooth=False)
    ball(DARK(), 0.17, (0.52, 0, deck + 1.33), (0.12, 1, 1))
    box(DARK(), (0.03, 0.16, 0.12), (0.525, 0, deck + 1.16), bevel=0)
    cyl(d, 0.05, 1.2, (3.1, 0, deck + 0.24), (0, PI / 2 - 0.35, 0), r2=0.025)
    finish('ship', ground=False)


def lighthouse():
    r0, r1, H = 0.78, 0.52, 4.6
    for i in range(6):
        z0, z1 = H * i / 6, H * (i + 1) / 6
        a, b = r0 + (r1 - r0) * i / 6, r0 + (r1 - r0) * (i + 1) / 6
        lathe(C('#dc2626' if i % 2 else '#f8fafc', 0.5), [(a, z0), (b, z1)], seg=32)
    cyl(C('#374151', 0.5), 0.78, 0.09, (0, 0, H + 0.04), seg=32)
    cyl(C('#bfe8ff', 0.05, 0, 0, 0.35), 0.36, 0.6, (0, 0, H + 0.38), seg=16)
    ball(C('#fff3b0', 0.2, 0, 4), 0.2, (0, 0, H + 0.38))
    lathe(C('#dc2626', 0.4), [(0.5, H + 0.68), (0.46, H + 0.76), (0.06, H + 1.1), (0, H + 1.12)])
    ball(GOLD(), 0.07, (0, 0, H + 1.16))
    for i in range(16):
        a = i / 16 * 2 * PI
        cyl(C('#e5e7eb', 0.4), 0.014, 0.26, (math.cos(a) * 0.73, math.sin(a) * 0.73, H + 0.2), seg=6)
    torus(C('#e5e7eb', 0.4), 0.73, 0.018, (0, 0, H + 0.33))
    finish('lighthouse', ground=False)


def castle():
    s, s2 = C('#dcb878', 1.0), C('#c9a262', 1.0)
    def tower(x, y, r, h):
        lathe(s, [(0, 0), (r * 1.12, 0), (r, h), (r * 1.14, h + 0.03), (r * 1.14, h + 0.12), (0, h + 0.1)], (x, y, 0), seg=20)
        for i in range(8):
            a = i / 8 * 2 * PI
            box(s2, (0.07, 0.07, 0.09), (x + math.cos(a) * r, y + math.sin(a) * r, h + 0.15), (0, 0, a), 0.05)
    for x in (-0.95, 0.95):
        for y in (-0.95, 0.95):
            tower(x, y, 0.24, 0.62)
    tower(0, -0.55, 0.32, 1.0)
    for (cx, cy, sx, sy) in ((0, -0.95, 1.5, 0.2), (-0.95, 0, 0.2, 1.5), (0.95, 0, 0.2, 1.5), (-0.68, 0.95, 0.42, 0.2), (0.68, 0.95, 0.42, 0.2)):
        box(s, (sx, sy, 0.46), (cx, cy, 0.23), bevel=0.04)
        n = max(2, int(max(sx, sy) / 0.17))
        for i in range(n):
            o = (i + 0.5) / n - 0.5
            box(s2, (0.08, 0.08, 0.08), (cx + (o * sx if sx > sy else 0), cy + (o * sy if sy > sx else 0), 0.49), bevel=0.05)
    cyl(WOOD(), 0.012, 0.5, (0, -0.55, 1.35), seg=6)
    extrude(C('#ef4444', 0.8), [(0, 1.42), (0.28, 1.5), (0, 1.58)], 0.01, (0, -0.55, 0))
    finish('castle', ground=False)


def umbrella():
    cyl(C('#f8fafc', 0.4), 0.022, 1.7, (0, 0, 0.85))
    for i in range(8):
        bm = bmesh.new()
        a0, a1 = i / 8 * 2 * PI, (i + 1) / 8 * 2 * PI
        prof = [(0, 1.72), (0.4, 1.62), (0.75, 1.44), (0.98, 1.22)]
        L = [bm.verts.new((math.cos(a0) * r, math.sin(a0) * r, z)) for r, z in prof]
        R = [bm.verts.new((math.cos(a1) * r, math.sin(a1) * r, z)) for r, z in prof]
        for j in range(3):
            bm.faces.new((L[j], L[j + 1], R[j + 1], R[j]))
            bm.faces.new([bm.verts.new(v.co - Vector((0, 0, 0.01))) for v in (R[j], R[j + 1], L[j + 1], L[j])])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        add(bm, C('#f43f5e' if i % 2 else '#fef9c3', 0.8), smooth=False)
    finish('umbrella', ground=False)


def crab():
    r = C('#ef5a3c', 0.45)
    ball(r, 0.13, (0, 0, 0.1), (1.25, 0.9, 0.6))
    for s in (-1, 1):
        tube(r, [(s * 0.05, -0.08, 0.14), (s * 0.055, -0.1, 0.22)], 0.012, seg=6)
        ball(C('#ffffff', 0.2), 0.024, (s * 0.055, -0.1, 0.235), seg=8)
        ball(DARK(), 0.014, (s * 0.055, -0.12, 0.238), seg=8)
        tube(r, [(s * 0.13, -0.05, 0.11), (s * 0.23, -0.1, 0.13), (s * 0.22, -0.2, 0.14)], 0.02, seg=6)
        ball(r, 0.055, (s * 0.21, -0.25, 0.15), (0.8, 1.2, 0.6), seg=10)
        for k in range(3):
            y = -0.03 + k * 0.05
            tube(r, [(s * 0.12, y, 0.1), (s * 0.21, y + 0.01, 0.12), (s * 0.26, y + 0.02, 0.0)], 0.013, seg=5)
    finish('crab', ground=False)


def rocks():
    for i, (c, sc) in enumerate((('#8f8a80', (1, 0.8, 0.7)), ('#7f7a72', (0.8, 1, 1.0)), ('#9b958a', (1.2, 0.9, 0.55)))):
        ico(C(c, 0.95), 0.5, (0, 0, 0), sc, sub=3, rough=0.55, seed=i + 1)
        finish(f'rock_{i}')
    for i, (c, w, h) in enumerate((('#c2673a', 1.0, 2.2), ('#b35a31', 1.5, 1.6), ('#cf7a48', 0.8, 3.0))):
        # layered red-rock mesa
        wob = lambda a, z, i=i: 1 + 0.16 * noise.noise(Vector((math.cos(a) * 1.4 + i * 5, math.sin(a) * 1.4, z * 0.5))) + 0.05 * math.sin(z * 9)
        prof = [(w * 1.25, 0), (w * 1.12, h * 0.12), (w * 0.95, h * 0.2), (w * 0.98, h * 0.4), (w * 0.84, h * 0.45), (w * 0.88, h * 0.7), (w * 0.74, h * 0.75), (w * 0.78, h * 0.95), (w * 0.6, h), (0, h * 1.01)]
        lathe(C(c, 1.0), prof, seg=18, wobble=wob)
        for p in _parts[-1].data.polygons:
            p.use_smooth = False
        finish(f'mesa_{i}')


def cactus():
    g = C('#3f8f4f', 0.8)
    rib = lambda a, z: 1 + 0.09 * math.cos(a * 9)
    lathe(g, [(0.12, 0), (0.15, 0.3), (0.15, 0.95), (0.1, 1.12), (0, 1.17)], seg=36, wobble=rib)
    for s, z, h in ((-1, 0.45, 0.45), (1, 0.6, 0.35)):
        tube(g, [(s * 0.1, 0, z), (s * 0.3, 0, z + 0.03), (s * 0.36, 0, z + 0.14), (s * 0.36, 0, z + h)], 0.075, seg=12)
        ball(g, 0.075, (s * 0.36, 0, z + h), seg=12)
    ball(C('#f472b6', 0.6), 0.06, (0, 0, 1.19), (1, 1, 0.7), seg=10)
    finish('cactus', ground=False)


def kitchen():
    # toaster 0.3 wide
    r = C('#dc2626', 0.25, 0.1)
    box(r, (0.34, 0.2, 0.2), (0, 0, 0.12), bevel=0.14)
    for y in (-0.04, 0.04):
        box(DARK(), (0.25, 0.03, 0.01), (0, y, 0.218), bevel=0)
        box(C('#d9a05b', 0.9), (0.15, 0.018, 0.12), (0, y, 0.25), bevel=0.1)
    box(STEEL(), (0.02, 0.05, 0.02), (0.18, 0, 0.16))
    cyl(STEEL(), 0.022, 0.02, (0.175, 0.06, 0.08), (0, PI / 2, 0))
    finish('toaster')
    # kettle
    lathe(C('#0ea5e9', 0.18, 0.2), [(0, 0), (0.12, 0), (0.135, 0.03), (0.125, 0.14), (0.07, 0.21), (0, 0.22)])
    ball(DARK(), 0.018, (0, 0, 0.235))
    tube(C('#0ea5e9', 0.18, 0.2), [(0.11, 0, 0.1), (0.17, 0, 0.15), (0.2, 0, 0.19)], lambda t: 0.03 - 0.014 * t)
    torus(DARK(), 0.1, 0.012, (0, 0, 0.2), (PI / 2, 0, 0), PI)
    finish('kettle')
    # stand mixer
    m = C('#f9a8d4', 0.25, 0.1)
    box(m, (0.34, 0.2, 0.05), (0, 0, 0.025), bevel=0.2)
    box(m, (0.09, 0.12, 0.28), (-0.11, 0, 0.17), bevel=0.2)
    ball(m, 0.085, (0.03, 0, 0.35), (2.3, 0.9, 0.85))
    lathe(STEEL(), [(0, 0.055), (0.06, 0.055), (0.1, 0.1), (0.115, 0.21), (0.11, 0.21), (0.09, 0.11), (0, 0.075)], (0.09, 0, 0))
    cyl(STEEL(), 0.012, 0.12, (0.1, 0, 0.23))
    finish('mixer')
    # frying pan
    lathe(C('#2b2f36', 0.4, 0.4), [(0, 0), (0.13, 0), (0.165, 0.045), (0.155, 0.045), (0.125, 0.01), (0, 0.01)])
    tube(DARK(), [(0.16, 0, 0.035), (0.28, 0, 0.055), (0.38, 0, 0.055)], 0.014)
    lathe(C('#fffef5', 0.4), [(0, 0.012), (0.075, 0.012), (0.07, 0.02), (0, 0.022)], wobble=lambda a, z: 1 + 0.12 * math.sin(a * 3) + 0.06 * math.sin(a * 5))
    ball(C('#fbbf24', 0.3), 0.03, (0.01, 0, 0.02), (1, 1, 0.6))
    finish('pan', ground=False)
    # pot
    lathe(STEEL(), [(0, 0), (0.13, 0), (0.135, 0.01), (0.135, 0.17), (0.142, 0.175), (0.13, 0.18), (0, 0.205)])
    ball(DARK(), 0.02, (0, 0, 0.215))
    for s in (-1, 1):
        torus(DARK(), 0.035, 0.009, (s * 0.14, 0, 0.13), (0, 0, PI / 2 if s < 0 else -PI / 2), PI)
    finish('pot')
    # fruit (dynamic props)
    lathe(C('#dc2626', 0.25), [(0, 0.012), (0.02, 0.0), (0.036, 0.018), (0.041, 0.042), (0.034, 0.068), (0.012, 0.07), (0, 0.062)])
    tube(WOOD(), [(0, 0, 0.06), (0.004, 0, 0.085)], 0.0025, seg=6)
    ball(C('#22c55e', 0.5), 0.012, (0.014, 0, 0.082), (1.4, 0.7, 0.2), seg=8)
    finish('apple')
    ball(C('#fb923c', 0.6), 0.04, (0, 0, 0.04))
    cyl(C('#16a34a', 0.6), 0.004, 0.004, (0, 0, 0.08), seg=6)
    finish('orange')
    tube(C('#fde047', 0.45), [(math.cos(a) * 0.1, 0, math.sin(a) * 0.1) for a in [PI * (1.15 + 0.7 * i / 12) for i in range(13)]], lambda t: 0.004 + 0.016 * math.sin(PI * min(1, max(0.0, t * 0.94 + 0.03))) ** 0.6, seg=8)
    finish('banana')
    # dog bowl
    lathe(C('#3b82f6', 0.3), [(0, 0), (0.17, 0), (0.14, 0.08), (0.12, 0.08), (0.1, 0.03), (0, 0.03)])
    ball(C('#92400e', 0.9), 0.1, (0, 0, 0.035), (1, 1, 0.42))
    finish('dogbowl')
    # broom leaning cat? no: tap
    s = STEEL()
    cyl(s, 0.025, 0.05, (0, 0, 0.025))
    tube(s, [(0, 0, 0.04), (0, 0, 0.24), (0.03, 0, 0.3), (0.1, 0, 0.32), (0.16, 0, 0.29), (0.17, 0, 0.24)], 0.013)
    finish('tap', ground=False)


def mushroom():
    lathe(C('#fef3c7', 0.7), [(0, 0), (0.1, 0), (0.07, 0.15), (0.075, 0.26), (0, 0.27)])
    lathe(C('#e11d48', 0.45), [(0.05, 0.24), (0.25, 0.22), (0.24, 0.31), (0.14, 0.42), (0, 0.45)])
    for i in range(7):
        a = i * 2.4
        r = 0.05 + 0.024 * i
        ball(C('#ffffff', 0.6), 0.032, (math.cos(a) * r, math.sin(a) * r, 0.44 - r * r * 2.6), (1, 1, 0.5), seg=10)
    finish('mushroom', ground=False)


bpy.ops.wm.read_factory_settings(use_empty=True)
for fn in TREASURES:
    fn()
    finish(fn.__name__)
export('treasures.glb')
palm('palm_a', 2.6, 0.55, 1)
palm('palm_b', 3.2, -0.8, 2)
ship(); lighthouse(); castle(); umbrella(); crab(); rocks(); cactus(); kitchen(); mushroom()
export('scenery.glb')

# Contact sheets for a visual check: blender ... -- out sheet.png
extra = sys.argv[sys.argv.index('--') + 1:][1:]
if extra:
    sc = bpy.context.scene
    objs = [o for o in sc.objects if o.type == 'MESH']
    cols = 9
    for i, o in enumerate(objs):
        o.hide_render = False
        m = max(o.dimensions)
        o.scale = (0.85 / m,) * 3
        o.location = ((i % cols) * 1.15, 0, -(i // cols) * 1.25)
    rows = (len(objs) - 1) // cols + 1
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = cols * 1.2
    cx, cz = (cols - 1) * 1.15 / 2, -(rows - 1) * 1.25 / 2 + 0.35
    cam.location = (cx, -20, cz + 5)
    cam.rotation_euler = (math.atan2(20, 5), 0, 0)
    sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (0.7, 0.3, 0)
    sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.7, 0.8, 1)
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.eevee.taa_render_samples = 8
    sc.render.resolution_x, sc.render.resolution_y = 1500, int(1500 * rows * 1.25 / (cols * 1.2)) + 60
    sc.render.filepath = extra[0]
    bpy.ops.render.render(write_still=True)
