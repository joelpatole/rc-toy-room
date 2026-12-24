"""Turn the downloaded life-size woman into a Toy Room figure: doll size, satin plastic, on a round stand.

  blender -b --factory-startup -P tools/blender/convert_figure.py -- woman_63_5K.glb public/models/figure.glb

Output: one node `figure` with 2 materials, standing on y = 0, facing +z, y up (glTF).
"""
import bpy, math, sys
from mathutils import Matrix, Vector

HEIGHT, BASE_R, BASE_H = 0.3, 0.078, 0.014
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
o = next(o for o in bpy.data.objects if o.type == 'MESH')
o.data.transform(o.matrix_world)
o.matrix_world = Matrix()
co = [v.co for v in o.data.vertices]
lo, hi = (Vector([f(c[i] for c in co) for i in range(3)]) for f in (min, max))
# Centre the feet, not the arms and hair, on the stand
feet = [c for c in co if c.z < lo.z + .05 * (hi.z - lo.z)]
mid = [(min(c[i] for c in feet) + max(c[i] for c in feet)) / 2 for i in (0, 1)]
s = HEIGHT / (hi.z - lo.z)
o.data.transform(Matrix.Translation((0, 0, BASE_H - .0005)) @ Matrix.Scale(s, 4) @ Matrix.Translation((-mid[0], -mid[1], -lo.z)))
print('FEET', [round((max(c[i] for c in feet) - min(c[i] for c in feet)) * s, 3) for i in (0, 1)])

old = o.data.materials[0].node_tree
images = {i.name: i for i in bpy.data.images}
m = bpy.data.materials.new('figure')
m.use_nodes = True
b = m.node_tree.nodes['Principled BSDF']
b.inputs['Roughness'].default_value = 0.5
color = next(i for n, i in images.items() if 'normal' not in n and 'metallic' not in n)
normal = next(i for n, i in images.items() if 'normal' in n)
for img, size in ((color, 1024), (normal, 512)):
    img.scale(size, size)
link, node = m.node_tree.links.new, m.node_tree.nodes.new
t = node('ShaderNodeTexImage'); t.image = color
link(t.outputs['Color'], b.inputs['Base Color'])
t = node('ShaderNodeTexImage'); t.image = normal
n = node('ShaderNodeNormalMap')
link(t.outputs['Color'], n.inputs['Color'])
link(n.outputs['Normal'], b.inputs['Normal'])
o.data.materials[0] = m

stand = bpy.data.materials.new('stand')
stand.use_nodes = True
b = stand.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.02, 0.32, 0.42, 1)
b.inputs['Roughness'].default_value = 0.35
bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=BASE_R, depth=BASE_H, location=(0, 0, BASE_H / 2))
base = bpy.context.object
mod = base.modifiers.new('b', 'BEVEL')
mod.width, mod.segments = .003, 2
bpy.ops.object.modifier_apply(modifier='b')
bpy.ops.object.transform_apply()
base.data.materials.append(stand)
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
bpy.ops.object.select_all(action='DESELECT')
base.select_set(True); o.select_set(True)
bpy.context.view_layer.objects.active = o
bpy.ops.object.join()
o.name = o.data.name = 'figure'
co = [v.co for v in o.data.vertices]
print('BOX', [[round(f(c[i] for c in co), 3) for i in range(3)] for f in (min, max)], len(o.data.polygons), 'faces')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=88, export_animations=False)
