"""Convert the downloaded 2016 Range Rover Sport .obj into the game's normalised car GLB.

  blender -b --factory-startup -P tools/blender/convert_rrsport.py -- "2016 Custom Range Rover Sport.obj" out.glb

The original has 1.5 million triangles, most of them in lamp internals and wire mesh a few
millimetres wide. Every part is named, so RULES gives each one a material and, if needed, a
triangle budget; parts that cannot be seen at toy size are dropped.

Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bmesh, bpy, math, sys
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)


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
    'body': mat('rrs_body', (0.5, 0.01, 0.015), 0.4, 0.3, coat=1),
    'gloss': mat('rrs_gloss', (0.008, 0.008, 0.009), 0.2, 0.14),
    'black': mat('rrs_black', (0.012, 0.012, 0.013), 0.1, 0.55),
    'window': mat('rrs_window', (0.008, 0.009, 0.011), 0.2, 0.06),
    'chrome': mat('rrs_chrome', (0.62, 0.62, 0.64), 1, 0.17),
    'lens': mat('rrs_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.16),
    'smoke': mat('rrs_smoke', (0.12, 0.01, 0.01), 0, 0.04, alpha=0.35),
    'amber': mat('rrs_signal', (0.9, 0.3, 0.01), 0, 0.3),
    'head': mat('rrs_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
    'tail': mat('rrs_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'reverse': mat('rrs_reverse', (0.75, 0.75, 0.75), 0.2, 0.2),
    'badge': mat('rrs_badge', (0.005, 0.09, 0.035), 0.2, 0.3),
    'red': mat('rrs_red', (0.55, 0.01, 0.01), 0.1, 0.3),
    'tyre': mat('rrs_tyre', (0.016, 0.016, 0.016), 0, 0.88),
    'face': mat('rrs_rim_face', (0.5, 0.5, 0.52), 0.7, 0.28),
    'disc': mat('rrs_disc', (0.3, 0.3, 0.3), 0.7, 0.4),
}
# What the file's own materials become when no rule below says otherwise
BY_MATERIAL = {
    'Car_Paint': 'body', 'Glossy_Black': 'gloss', 'Plastic': 'gloss', 'Windows': 'window', 'Mirror': 'chrome', 'Chrome': 'chrome',
    'Blurry_Chrome': 'chrome', 'X_Blurry_Chrome': 'chrome', 'Material.016': 'chrome', 'Material.009': 'chrome', 'Light_Clear_Glass': 'lens',
    'TailLights': 'tail', 'TailLight_LEDs': 'tail', 'Red_Taillights_Bump_Glass': 'tail', 'Front_LED': 'head', 'Front_Sig_Ligh': 'head',
    "Front_Bumper_DRL's": 'head', 'Tire_No_Sidewall': 'tyre', 'Brake_Hub': 'disc', 'Brake_Disc': 'disc',
}  # everything else: black
# (start of the part's name, material or None to drop it, triangle budget); the first match counts
RULES = [
    # wire mesh, bulbs and glass covers too fine to see
    ('CustomFront_Bumper_Center_Mesh', None, 0), ('Custom_Front_Bumper_Side_Mesh', None, 0), ('Side_Vent_Mesh_Mesh', None, 0), ('Hood_Fake_Air_InTake_Vent_Mesh_Extruder', None, 0), ('Rear_Bumper_Mesh_Diff', None, 0),
    ('Inner_Spoiler_BrakeLight_Base', None, 0), ('TailLight__The_LED_Cover', None, 0), ('TailLight_Blade_LED_Cover', None, 0), ('Bi_Div', None, 0),
    ('TailLight_TurnSignal_Dual', None, 0), ('LandRover_Glossy_Cover', None, 0), ('Front_Bumper_Sensor', None, 0), ('Front_Bumper_Camera', None, 0),
    # front lamps
    ('Bi_Mesh', 'reverse', 700), ('Bi_Disc_Chrome_Diff', 'chrome', 1200), ('Bi_Disc_Black_House', 'gloss', 900), ('Bi_Disc_Chrome_Black', 'gloss', 500),
    ('The_Bi_Sec', 'gloss', 900), ('HeadLight_LED_Chrome', 'chrome', 1800), ('HeadLight_LED_Black', 'gloss', 1200), ('HeadLight_Parking', 'chrome', 900),
    ('Front_Bumper_Air_InTake_FogLIGHT_In', 'chrome', 900),
    # rear lamps
    ('TailLight_flower_Blade', 'tail', 1400), ('TailLight_flower_LED', 'tail', 700), ('TailLight_Reverse', 'reverse', 500), ('TailLight_Chrome', 'chrome', 1100),
    ('TailLight_TurnSignal_Center', 'amber', 0), ('TailLight_TurnSignal', 'chrome', 700), ('TailLight_Glass', 'smoke', 0), ('BrakeLight_LED', 'tail', 200),
    ('Inner_Spoiler_BrakeLight_Cover', 'gloss', 300),
    # lettering
    ('LandRover_Base_Plate_Ring', 'chrome', 200), ('LandRover_Base_Plate', 'badge', 200), ('LandRover_Base_House', 'gloss', 200), ('LandRover', 'chrome', 900), ('K__E__N', 'chrome', 900),
    ('SPORT_Chrome', 'chrome', 900), ('SPORT__red', 'red', 600),
    # trim
    ('Custom_Front_Bumper_Center___', 'gloss', 900),
    ('Window_Fames', 'gloss', 8000), ('Roof_Side_Shoulder', 'gloss', 9999), ('Custom_Muffler', 'black', 1200), ('Bottom_Cover', 'black', 2600), ('Roof_Side_Line', 'gloss', 1800),
    ('InnerRoof_Side', 'gloss', 900), ('Front_L_Wheel_Air', 'black', 300), ('Rear_L_Wheel_Air', 'black', 300), ('Door_Handle', 'body', 900),
    ('SideMirror_Base', 'gloss', 1200), ('Roof_Antenna', 'gloss', 400), ('Custom_Rear_Bumper_Wheel_Arch_Vent_Frame', 'gloss', 0),
    # wheels
    ('Tire_Mark', 'tyre', 900), ('Tire_2', 'tyre', 3000), ('Custom_Rim_Black', 'gloss', 3200), ('Custom_Rim_Chrome', 'face', 0), ('Custom_Rim_Mec_Base', 'gloss', 700),
    ('Bolts_Pad', 'gloss', 300), ('Bolts_', 'chrome', 500), ('Disks', 'disc', 900), ('Brake_Disk', 'disc', 500), ('Brake_Caliper', 'red', 900), ('Chrome_Brake', 'chrome', 0),
]
KEEP = {'body': 1, 'window': 1, 'lens': 1, 'smoke': 1, 'amber': 1}  # share of the triangles kept in parts without a budget
TURNS = ('Tire_', 'Custom_Rim', 'Bolts_', 'Disks', 'Brake_Disk')  # turn with the wheel; the calipers do not

corners = [o.matrix_world @ v.co for o in bpy.data.objects if o.name.startswith('Tire_2') for v in o.data.vertices]
lo, hi = (Vector([f(c[i] for c in corners) for i in range(3)]) for f in (min, max))
center = Vector(((lo.x + hi.x) / 2, 0, lo.z))

groups = {'body': [], 'wheel_fl': [], 'wheel_rl': []}
for o in list(bpy.data.objects):
    kind, budget = next(((k, b) for n, k, b in RULES if o.name.startswith(n)), (BY_MATERIAL.get(o.data.materials[0].name, 'black'), 0))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(Matrix.Translation(-center) @ o.matrix_world)
    group, x = 'body', sum(v.co.x for v in bm.verts) / len(bm.verts)
    if o.name.startswith(TURNS):
        group = 'wheel_' + ('f' if sum(v.co.y for v in bm.verts) < 0 else 'r') + 'l'
        if x < 0:
            kind = None  # the right-hand wheels are made from the left ones
    bpy.data.objects.remove(o)
    if not kind:
        bm.free()
        continue
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    for f in bm.faces:
        f.material_index = 0
    for uv in list(bm.loops.layers.uv.values()):
        bm.loops.layers.uv.remove(uv)
    me = bpy.data.meshes.new(f'{group}|{kind}')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[kind])
    part = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(part)
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    ratio = budget / n if budget else KEEP.get(kind, .4) if n > 200 else 1
    if ratio < .95:
        part.modifiers.new('d', 'DECIMATE').ratio = ratio
    groups[group].append(part)


def cull(o):
    """Delete triangles no camera can see. Only black parts (the underbody) count as seen from below."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    clear = {i for i, m in enumerate(o.data.materials) if m.name in ('rrs_lens', 'rrs_smoke')}
    bmesh.ops.triangulate(bm, faces=bm.faces)
    solid = bm.copy()
    bmesh.ops.delete(solid, geom=[f for f in solid.faces if f.material_index in clear], context='FACES')
    bvh = BVHTree.FromBMesh(solid)
    dirs = [Vector((math.sqrt(1 - z * z) * math.cos(i * 2.39996), math.sqrt(1 - z * z) * math.sin(i * 2.39996), z)) for i in range(60) for z in (1 - (i + .5) / 30,)]
    above, black = [d for d in dirs if d.z > -.35], o.data.materials.find('rrs_black')
    # From the windows up everything stays: the black lining there shows through the gaps between the doors
    inside = [f for f in bm.faces if f.material_index not in clear and f.calc_center_median().z < 1.2 and all(
        bvh.ray_cast(p + d * .001, d)[0] for p in (f.calc_center_median(), *(v.co.lerp(f.calc_center_median(), .1) for v in f.verts)) for d in (dirs if f.material_index == black or o.name != 'body' else above))]
    print('INSIDE', o.name, len(inside), 'of', len(bm.faces))
    bmesh.ops.delete(bm, geom=inside, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    solid.free()


bounds = lambda o, i: (min(v.co[i] for v in o.data.vertices), max(v.co[i] for v in o.data.vertices))
for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    cull(o)
    if name == 'body':
        continue
    hub = Vector([sum(bounds(o, i)) / 2 for i in range(3)])
    o.data.transform(Matrix.Translation(-hub))
    o.location = hub
    twin = bpy.data.objects.new(name[:-1] + 'r', o.data)  # same mesh, turned to face the other way
    twin.location = (-hub.x, hub.y, hub.z)
    twin.rotation_euler.z = math.pi
    bpy.context.scene.collection.objects.link(twin)

for o in bpy.data.objects:
    o.data.calc_loop_triangles()
    print('PART', o.name, len(o.data.loop_triangles), len(o.data.materials), [round(x, 3) for x in o.location], [tuple(round(x, 2) for x in bounds(o, i)) for i in range(3)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, use_selection=True)
