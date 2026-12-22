"""Convert the downloaded R8 OBJ into the game's normalised car GLB.

  blender -b --factory-startup -P tools/blender/convert_r8.py -- r8.obj textures_dir out.glb

Output convention (see src/vehicles/ModelLoader.js): metres, front = +Z (glTF),
nodes `body`, `wheel_fl/fr/rl/rr` with hub-centred origins, lowest point y = 0.
"""
import bpy, bmesh, math, sys, os, tempfile
from mathutils import Vector, Matrix

src, texdir, out = sys.argv[sys.argv.index('--') + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)

# The file reuses group names (4x "tyre"), so give every group its own object.
tmp = os.path.join(tempfile.mkdtemp(), 'r8_split.obj')
n = 0
with open(src, errors='replace') as f, open(tmp, 'w') as g:
    for line in f:
        if line.startswith('mtllib'):
            continue
        if line.startswith('g '):
            g.write(f'o part{n:03d}|{line[2:].strip()}\n')
            n += 1
        else:
            g.write(line)
# Keep the file's own axes: X = left, Y = up, Z = front
bpy.ops.wm.obj_import(filepath=tmp, forward_axis='Y', up_axis='Z', use_split_objects=True, use_split_groups=False)
S = 0.001


def tex(name):
    return bpy.data.images.load(os.path.join(texdir, name))


def mat(name, color, metal=0.0, rough=0.5, alpha=1.0, coat=0.0, emit=None, image=None):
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
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = tex(image)
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


M = {
    'body': mat('r8_body', (0.55, 0.57, 0.6), 0.4, 0.3, coat=1),
    'gloss': mat('r8_black_gloss', (0.012, 0.012, 0.014), 0.2, 0.18),
    'matt': mat('r8_carbon', (0.03, 0.03, 0.033), 0.1, 0.45),
    'trim': mat('r8_trim', (0.05, 0.05, 0.055), 0.3, 0.3, image='trim.jpg'),
    'tyre': mat('r8_tyre', (0.018, 0.018, 0.018), 0, 0.88),
    'rim': mat('r8_rim', (0.42, 0.43, 0.46), 0.9, 0.28),
    'chrome': mat('r8_chrome', (0.8, 0.8, 0.82), 1, 0.14),
    'alu': mat('r8_alu', (0.55, 0.55, 0.57), 0.9, 0.38, image='Aluminum_2.jpg'),
    'red': mat('r8_caliper', (0.6, 0.02, 0.02), 0.1, 0.35),
    'grille': mat('r8_grille', (0.02, 0.02, 0.02), 0.6, 0.55, image='grille.jpg'),
    'glass': mat('r8_glass', (0.02, 0.03, 0.04), 0.1, 0.04, alpha=0.55),
    'lampglass': mat('r8_lens', (0.9, 0.95, 1.0), 0, 0.03, alpha=0.18),
    'cloth': mat('r8_interior', (0.16, 0.12, 0.09), 0, 0.9),
    'tail': mat('r8_taillight', (0.5, 0.01, 0.01), 0, 0.3, emit=(1, 0.05, 0.03)),
    'head': mat('r8_headlight', (0.9, 0.95, 1), 0, 0.2, emit=(0.9, 0.95, 1)),
}
RULES = {
    'body color': 'body', 'black gloss': 'gloss', 'black matt': 'matt', 'trim': 'trim', 'tyre': 'tyre', 'rims 1': 'rim',
    'chrome': 'chrome', 'Aluminium 1': 'alu', 'Aluminum 2': 'alu', 'metal 1': 'red', 'metal 2': 'matt', 'grille': 'grille',
    'glass window': 'glass', 'glass lamp': 'lampglass', 'glass projector': 'chrome', 'interior 1': 'matt', 'interior 2': 'cloth',
    'interior roof': 'cloth', 'light': 'head', 'tail light red 1': 'tail', 'tail light red 2': 'matt', 'tail light red 3': 'tail',
    'logo red': 'red', 'Default 150:150:150': 'alu',
}
DECIMATE = {'rims 1': 0.42, 'chrome': 0.4, 'metal 2': 0.55, 'Aluminium 1': 0.6}

groups = {k: [] for k in ('body', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr')}
for o in list(bpy.context.scene.objects):
    kind = o.name.split('|', 1)[1].split('.')[0].strip()
    lo = Vector((min(v.co[i] for v in o.data.vertices) for i in range(3)))
    hi = Vector((max(v.co[i] for v in o.data.vertices) for i in range(3)))
    c = (lo + hi) / 2
    o.data.materials.clear()
    o.data.materials.append(M[RULES[kind]])
    for p in o.data.polygons:
        p.material_index = 0
    # Only textured parts need UVs; without them the seams disappear and vertices can be shared
    if RULES[kind] not in ('trim', 'alu', 'grille'):
        while o.data.uv_layers:
            o.data.uv_layers.remove(o.data.uv_layers[0])
    # Weld the exploded triangles (OBJ from KeyShot shares no vertices), then re-derive smooth shading
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.05)
    bm.to_mesh(o.data)
    bm.free()
    if kind in DECIMATE and len(o.data.polygons) > 250:
        d = o.modifiers.new('d', 'DECIMATE')
        d.ratio = DECIMATE[kind]
    # One-sided parts near a hub belong to a wheel; calipers stay on the body so they don't spin
    one_sided = lo.x > 600 or hi.x < -600
    if one_sided and kind in ('tyre', 'rims 1', 'chrome', 'metal 2'):
        groups['wheel_' + ('f' if c.z > 0 else 'r') + ('l' if c.x > 0 else 'r')].append(o)
    else:
        groups['body'].append(o)

for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    tyre = next((o for o in objs if '|tyre' in o.name), None)
    if tyre:
        co = [v.co for v in tyre.data.vertices]
        hub = Vector(((min(c[i] for c in co) + max(c[i] for c in co)) / 2 for i in range(3)))
    else:
        hub = Vector((0, 0, 0))
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(32))
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    # File axes (x, y up, z front) -> Blender (x, -z, y); the exporter's Y-up turns that back
    R = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0))).to_4x4()
    o.data.transform(R @ Matrix.Scale(S, 4) @ Matrix.Translation(-hub))
    o.matrix_world = Matrix.Translation(R @ (hub * S))
    print('PART', name, len(o.data.polygons), len(o.data.materials), [round(x, 3) for x in o.location])

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_image_format='JPEG')
