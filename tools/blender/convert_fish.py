"""Pond fish. Normalises a fish to length 1 along +x (nose forward, y up in the GLB), centred, with small textures.

  blender -b --factory-startup -P tools/blender/convert_fish.py -- "Fish Model 3.glb" public/models/fish.glb fish --nose=-y
  blender -b --factory-startup -P tools/blender/convert_fish.py -- "Fish Model 4 Koi.glb" public/models/koi.glb koi --nose=+x --pose=target_16

--nose  which way the nose points in the source (Blender axes)
--pose  shape key to use as the rest pose: pick the straightest, the game bends the body itself
"""
import argparse, bpy, math, sys
from mathutils import Matrix, Vector

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('name')
ap.add_argument('--nose', choices=['+x', '-x', '+y', '-y'], default='+x')
ap.add_argument('--pose')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
o = next(o for o in bpy.data.objects if o.type == 'MESH')
if o.data.shape_keys:
    pose = [k.co.copy() for k in o.data.shape_keys.key_blocks[a.pose or 0].data]
    o.shape_key_clear()
    for v, c in zip(o.data.vertices, pose):
        v.co = c
    # The stored normals belong to the old pose
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    # Texture seams split the mesh: weld them so the shading runs across (UVs live on the corners)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data); bm.free()
o.data.transform(o.matrix_world)
o.matrix_world = Matrix()
o.parent = None
o.data.transform(Matrix.Rotation({'+x': 0, '-y': math.pi / 2, '-x': math.pi, '+y': -math.pi / 2}[a.nose], 4, 'Z'))
co = [v.co for v in o.data.vertices]
lo = Vector([min(c[i] for c in co) for i in range(3)])
hi = Vector([max(c[i] for c in co) for i in range(3)])
o.data.transform(Matrix.Scale(1 / (hi.x - lo.x), 4) @ Matrix.Translation(-(lo + hi) / 2))
o.name = o.data.name = a.name
for im in bpy.data.images:
    limit = 512 if 'normal' in im.name.lower() else 1024
    if im.size[0] > limit:
        im.scale(limit, limit)
print('SIZE', [round(d / (hi.x - lo.x), 3) for d in hi - lo])
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_animations=False, export_morph=False)
