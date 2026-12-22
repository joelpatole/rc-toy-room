"""Pond fish: blender -b --factory-startup -P tools/blender/convert_fish.py -- <in.glb> <out.glb> [preview.png]
Normalises the fish to length 1 along +x (nose forward, y up in the GLB), centred, with a 1024 px texture."""
import bpy, sys, math
from mathutils import Matrix, Vector

src, out, *extra = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
o = next(o for o in bpy.data.objects if o.type == 'MESH')
o.data.transform(o.matrix_world)
o.matrix_world = Matrix()
o.parent = None
# Source: length along Blender y, nose at -y  ->  nose along +x
o.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
co = [v.co for v in o.data.vertices]
lo = Vector([min(c[i] for c in co) for i in range(3)])
hi = Vector([max(c[i] for c in co) for i in range(3)])
o.data.transform(Matrix.Scale(1 / (hi.x - lo.x), 4) @ Matrix.Translation(-(lo + hi) / 2))
o.name = o.data.name = 'fish'
for im in bpy.data.images:
    if im.size[0] > 1024:
        im.scale(1024, 1024)
print('SIZE', [round(d / (hi.x - lo.x), 3) for d in hi - lo])
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_animations=False)

if extra:
    sc = bpy.context.scene
    dup = [o]
    for r in ((0, 0, math.pi), (math.pi / 2, 0, 0), (0, 0, math.pi / 2)):
        d = o.copy(); sc.collection.objects.link(d); d.rotation_euler = r; dup.append(d)
    for i, d in enumerate(dup):
        d.location.x = i * 1.15
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 4.7
    cam.location = (1.72, -10, 0); cam.rotation_euler = (math.pi / 2, 0, 0); sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3
    sun.rotation_euler = (0.9, 0, 0); sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.6, 0.7, 1)
    sc.render.engine = 'BLENDER_EEVEE_NEXT'; sc.render.resolution_x, sc.render.resolution_y = 1500, 420
    sc.render.filepath = extra[0]; bpy.ops.render.render(write_still=True)
