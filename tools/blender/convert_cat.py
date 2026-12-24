"""Turn the downloaded cat statue into the Park's cat: simplified, given a skeleton, and animated.

  blender -b --factory-startup -P tools/blender/convert_cat.py -- "Cat Curious Pose.glb" public/models/cat.glb

The source is one frozen pose, without bones. Joint positions below were read off that pose, in metres,
after turning the body to face +x (z up, the cat's left = +y). Animations set the direction of every bone
directly, so they do not depend on the pose the statue happened to be in; the legs follow the paws (IK).
Output: nose along +x, y up (glTF), paws at y = 0, clips `idle`, `trot`, `run`, `tumble`.
"""
import bmesh, bpy, math, sys
from math import cos, pi, radians, sin
from mathutils import Matrix, Quaternion, Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
TRIS, MID, FPS = 15000, 0.07, 60

# name: (parent, head, tail)
BONES = {
    'root': (None, (0, .07, .235), (0, .07, .29)),
    'pelvis': ('root', (-.01, .07, .235), (-.13, .07, .235)),
    'chest': ('root', (.01, .07, .235), (.17, .066, .24)),
    'neck': ('chest', (.17, .066, .24), (.25, .022, .25)),
    'head': ('neck', (.25, .022, .25), (.31, -.02, .222)),
    'tail1': ('pelvis', (-.13, .057, .227), (-.18, .037, .173)),
    'tail2': ('tail1', (-.18, .037, .173), (-.24, .007, .137)),
    'tail3': ('tail2', (-.24, .007, .137), (-.293, -.007, .143)),
    'tail4': ('tail3', (-.293, -.007, .143), (-.335, -.025, .157)),
    'arm_l': ('chest', (.15, .108, .215), (.097, .122, .127)),
    'fore_l': ('arm_l', (.097, .122, .127), (.085, .12, .037)),
    'hand_l': ('fore_l', (.085, .12, .037), (.117, .12, .01)),
    'arm_r': ('chest', (.147, .034, .21), (.135, .03, .108)),
    'fore_r': ('arm_r', (.135, .03, .108), (.205, .033, .047)),
    'hand_r': ('fore_r', (.205, .033, .047), (.238, .033, .014)),
    'thigh_l': ('pelvis', (-.11, .108, .225), (-.105, .125, .127)),
    'shin_l': ('thigh_l', (-.105, .125, .127), (-.178, .15, .1)),
    'foot_l': ('shin_l', (-.178, .15, .1), (-.172, .163, .018)),
    'thigh_r': ('pelvis', (-.095, .034, .22), (-.032, .035, .122)),
    'shin_r': ('thigh_r', (-.032, .035, .122), (-.088, .053, .066)),
    'foot_r': ('shin_r', (-.088, .053, .066), (-.037, .06, .015)),
}
BONES = {k: (p, Vector(a) - Vector((0, MID, 0)), Vector(b) - Vector((0, MID, 0))) for k, (p, a, b) in BONES.items()}

# ── Mesh ──
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
parts = [o for o in bpy.data.objects if o.type == 'MESH']
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
cat = bpy.context.view_layer.objects.active
while len(cat.data.uv_layers) > 1:  # the extra UV maps are copies for the other textures
    cat.data.uv_layers.remove(cat.data.uv_layers[-1])
bpy.ops.mesh.customdata_custom_splitnormals_clear()
bm = bmesh.new()
bm.from_mesh(cat.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
bm.transform(Matrix.Translation((0, -MID, 0)) @ Matrix.Rotation(radians(56), 4, 'Z'))
bm.to_mesh(cat.data)
bm.free()
cat.modifiers.new('d', 'DECIMATE').ratio = TRIS / len(cat.data.polygons)
bpy.ops.object.modifier_apply(modifier='d')
cat.data.polygons.foreach_set('use_smooth', [True] * len(cat.data.polygons))
cat.name = cat.data.name = 'cat'

m = bpy.data.materials.new('cat')
m.use_nodes = True
b = m.node_tree.nodes['Principled BSDF']
b.inputs['Roughness'].default_value = 0.85
img = next(i for i in bpy.data.images if 'baseColor' in i.name)
img.scale(1024, 1024)
t = m.node_tree.nodes.new('ShaderNodeTexImage')
t.image = img
m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
cat.data.materials.clear()
cat.data.materials.append(m)

# ── Skeleton ──
arm = bpy.data.armatures.new('rig')
rig = bpy.data.objects.new('rig', arm)
bpy.context.scene.collection.objects.link(rig)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, (parent, a, z) in BONES.items():
    e = arm.edit_bones.new(name)
    e.head, e.tail = a, z
    e.parent = arm.edit_bones[parent] if parent else None
    e.use_deform = name != 'root'
bpy.ops.object.mode_set(mode='OBJECT')
# Automatic weights need a watertight mesh, which loose whiskers are not: weight a remeshed copy and transfer
solid = cat.copy()
solid.data = cat.data.copy()
bpy.context.scene.collection.objects.link(solid)
r = solid.modifiers.new('r', 'REMESH')
r.mode, r.voxel_size = 'VOXEL', .004
bpy.context.view_layer.objects.active = solid
bpy.ops.object.modifier_apply(modifier='r')
solid.select_set(True)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for g in solid.vertex_groups:
    cat.vertex_groups.new(name=g.name)
d = cat.modifiers.new('w', 'DATA_TRANSFER')
d.object, d.use_vert_data, d.data_types_verts, d.vert_mapping = solid, True, {'VGROUP_WEIGHTS'}, 'POLYINTERP_NEAREST'
bpy.context.view_layer.objects.active = cat
bpy.ops.object.modifier_apply(modifier='w')
bpy.data.objects.remove(solid)
cat.parent = rig
cat.modifiers.new('rig', 'ARMATURE').object = rig
head, lost = cat.vertex_groups['head'], 0
for v in cat.data.vertices:
    if v.co.x > .3 or (v.co.x > .205 and v.co.z > .289) or sum(g.weight for g in v.groups) < .01:  # face, ears and loose whiskers move as one
        lost += sum(g.weight for g in v.groups) < .01
        for g in list(v.groups):
            cat.vertex_groups[g.group].remove([v.index])
        head.add([v.index], 1, 'REPLACE')
print('CAT tris', len(cat.data.polygons), 'unweighted', lost)

# ── Posing: every bone is given the direction it should point in ──
REST = {k: arm.bones[k].matrix_local.copy() for k in BONES}
LEN = {k: (z - a).length for k, (p, a, z) in BONES.items()}
down = lambda a, y=0.0: Vector((sin(radians(a)), y, -cos(radians(a))))  # 0° = straight down, + = forward


class Pose:
    def __init__(self, at=(0, 0, 0), turn=None):
        self.turn, self.at, self.head = {}, {}, {}
        self.turn['root'] = turn or Quaternion()
        self.head['root'] = BONES['root'][1] + Vector(at)

    def start(self, k):
        if k not in self.head:
            p = BONES[k][0]
            self.head[k] = self.start(p) + self.turn[p] @ (BONES[k][1] - BONES[p][1])
        return self.head[k]

    def aim(self, k, d):
        self.start(k)
        self.turn[k] = (BONES[k][2] - BONES[k][1]).rotation_difference(Vector(d))
        return self.head[k] + Vector(d).normalized() * LEN[k]

    def leg(self, names, paw, ankle, bend):
        """Two-bone IK: puts the last bone's tip on `paw`, that bone leaning by `ankle` degrees."""
        a, b, c = names
        s = self.start(a)
        goal = Vector(paw) - down(ankle) * LEN[c]
        d = goal - s
        r = min(max(d.length, abs(LEN[a] - LEN[b]) + .004), LEN[a] + LEN[b] - .002)
        d.normalize()
        k = (LEN[a] ** 2 + r * r - LEN[b] ** 2) / (2 * r * LEN[a])
        side = Vector((-d.z, 0, d.x)) * bend
        joint = self.aim(a, d * k + side * math.sqrt(max(0, 1 - k * k)))
        self.aim(b, s + d * r - joint)
        self.aim(c, down(ankle))

    def key(self, frame):
        for k, (p, a, z) in BONES.items():
            self.start(k)
            world = Matrix.LocRotScale(self.head[k], self.turn[k] @ REST[k].to_quaternion(), None)
            if p:
                pw = Matrix.LocRotScale(self.head[p], self.turn[p] @ REST[p].to_quaternion(), None)
                basis = (REST[p].inverted() @ REST[k]).inverted() @ pw.inverted() @ world
            else:
                basis = REST[k].inverted() @ world
            pb = rig.pose.bones[k]
            pb.rotation_mode = 'QUATERNION'
            loc, q, _ = basis.decompose()
            pb.rotation_quaternion = q if q.dot(LAST.get(k, q)) >= 0 else -q
            LAST[k] = pb.rotation_quaternion.copy()
            pb.keyframe_insert('rotation_quaternion', frame=frame)
            if k == 'root':
                pb.location = loc
                pb.keyframe_insert('location', frame=frame)


FRONT, HIND = ('arm_%s', 'fore_%s', 'hand_%s'), ('thigh_%s', 'shin_%s', 'foot_%s')
chain = lambda names, s: [n % s for n in names]
mix = lambda a, z, t: a + (z - a) * t
ease = lambda t: t * t * (3 - 2 * t)
wave = lambda t, at=0.0: cos(2 * pi * (t - at))


def step(t, duty, stride, lift):
    """Paw path: planted and moving back at constant speed, then swung forward. -> x, z, 0..1 through stance, 0..1 through swing"""
    t %= 1
    if t < duty:
        return stride * (.5 - t / duty), 0, t / duty, 0
    s = (t - duty) / (1 - duty)
    return stride * (ease(s) - .5), lift * sin(pi * s) ** .8, 1, s


def gait(p, t, phases, duty, stride, lift, spread):
    for s, sign in (('l', 1), ('r', -1)):
        x, z, st, sw = step(t - phases['f' + s], duty, stride, lift)
        ankle = mix(50, 5, st) if not sw else mix(5, -75, ease(min(1, sw * 2.5))) if sw < .4 else mix(-75, 50, ease((sw - .4) / .6))
        p.leg(chain(FRONT, s), (.15 + x, sign * spread, .012 + z), ankle, -1)
        x, z, st, sw = step(t - phases['h' + s], duty, stride, lift)
        ankle = mix(42, -8, st) if not sw else mix(-8, -25, ease(min(1, sw * 3))) if sw < .33 else mix(-25, 42, ease((sw - .33) / .67))
        p.leg(chain(HIND, s), (-.095 + x, sign * spread, .015 + z), ankle, 1)


def tail(p, angles, sway):
    for i, a in enumerate(angles):
        p.aim(f'tail{i + 1}', (-cos(radians(a)), sin(radians(sway * (i + 1) / 2)), sin(radians(a))))


def idle(t):
    br = sin(2 * pi * t * 3)
    p = Pose((0, 0, .001 * br))
    p.aim('pelvis', (-1, 0, -.03)); p.aim('chest', (1, 0, .05 + .008 * br))
    look = radians(28) * sin(2 * pi * t) + radians(8) * sin(6 * pi * t)
    p.aim('neck', (cos(look / 3), sin(look / 3), .42)); p.aim('head', (cos(look), sin(look), -.38 + .08 * sin(4 * pi * t)))
    tail(p, (-52, -22, 12, 38), 16 * sin(4 * pi * t))
    gait(p, 0, dict(fl=-.5, fr=-.42, hl=-.42, hr=-.55), 1, .06, 0, .042)
    return p


def trot(t):
    p = Pose((0, .003 * wave(t), .004 * wave(2 * t, .1)))
    p.aim('pelvis', (-1, .05 * wave(t), -.03)); p.aim('chest', (1, .05 * wave(t), .03))
    p.aim('neck', (1, -.02 * wave(t), .3 + .03 * wave(2 * t))); p.aim('head', (1, 0, -.4))
    tail(p, (-20, 5, 30, 50), 9 * wave(t, .1))
    gait(p, t, dict(fl=0, hr=.03, fr=.5, hl=.53), .5, .17, .045, .034)
    return p


def run(t):
    # The back opens as the hind legs push off and rounds as all four gather under the belly
    flex = wave(t, .32)
    p = Pose((.006 * wave(t, .1), 0, -.012 + .02 * wave(t, .42) + .006 * wave(2 * t, .4)))
    p.aim('pelvis', (-1, 0, -.12 + .27 * flex)); p.aim('chest', (1, 0, -.02 + .16 * wave(t, .22)))
    p.aim('neck', (1, 0, .22 - .12 * wave(t, .25))); p.aim('head', (1, 0, -.36 + .05 * wave(t, .3)))
    tail(p, (4 + 14 * wave(t, .5), 10 + 14 * wave(t, .62), 12 + 14 * wave(t, .74), 14 + 14 * wave(t, .86)), 5 * sin(2 * pi * t))
    gait(p, t, dict(hr=0, hl=.1, fr=.46, fl=.57), .26, .23, .06, .034)
    return p


def tumble(t):
    p = Pose()
    p.aim('pelvis', (-1, .1 * wave(t), -.42)); p.aim('chest', (1, .12 * wave(t, .2), -.22))
    p.aim('neck', (1, .3 * wave(t, .1), .05)); p.aim('head', (1, .35 * wave(t, .2), -.5))
    tail(p, (-25 + 30 * wave(t), 5 + 35 * wave(t, .2), 25 * wave(t, .4), 25 * wave(t, .6)), 25 * wave(t, .3))
    for s, sign, at in (('l', 1, 0), ('r', -1, .37)):
        a, f, h = chain(FRONT, s)
        p.aim(a, down(12 + 32 * wave(t, at), sign * .35)); p.aim(f, down(48 + 38 * wave(t, at + .15), sign * .3)); p.aim(h, down(20 + 40 * wave(t, at + .3), sign * .1))
        a, f, h = chain(HIND, s)
        p.aim(a, down(30 + 30 * wave(t, at + .5), sign * .3)); p.aim(f, down(-38 + 30 * wave(t, at + .65), sign * .25)); p.aim(h, down(28 + 35 * wave(t, at + .8), sign * .1))
    return p


sc = bpy.context.scene
sc.render.fps = FPS
rig.animation_data_create()
for name, fn, seconds in (('idle', idle, 5), ('trot', trot, .38), ('run', run, .36), ('tumble', tumble, .55)):
    act = bpy.data.actions.new(name)
    rig.animation_data.action = act
    LAST, n = {}, round(seconds * FPS)
    every = 6 if name == 'idle' else 1
    for f in range(0, n + 1, every):
        fn(f / n).key(f)
    act.use_fake_user = True
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, act)
    track.mute = True
    print('CLIP', name, n, 'frames')
rig.animation_data.action = None

bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True); cat.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=88,
                          export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=2, export_optimize_animation_size=True)
