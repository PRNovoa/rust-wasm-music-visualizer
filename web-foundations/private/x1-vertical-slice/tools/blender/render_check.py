"""Re-import the shipped GLBs and render check images (asset review, not the app's look).

Usage (from the app folder):
  blender -b --factory-startup --python tools/blender/render_check.py -- <models_dir> <out_prefix>
Writes <out_prefix>_night.png (composed camera, night light) and <out_prefix>_inspect.png
(brighter overview to judge the assets themselves).
"""
import bpy
import json
import math
import os
import sys
from mathutils import Vector

models, prefix = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return {o.name: o for o in bpy.data.objects if o not in before}


forest = load(os.path.join(models, 'forest.glb'))
holder = forest['Instances']


def ground_height(x, y):  # same terrain formula as build_forest.py (Blender coords)
    r = math.hypot(x, y)
    return 0.25 * math.sin(x * 0.31) * math.cos(y * 0.27) * min(1, r / 8) + max(0, r - 9) * 0.06


for key in [k for k in holder.keys() if k.endswith(('_A', '_B', '_C'))]:
    proto = forest[key]
    for x, z, s, rot in json.loads(holder[key]):
        o = proto.copy()  # linked duplicate: shares the mesh, as InstancedMesh will
        coll.objects.link(o)
        o.location = (x, -z, ground_height(x, -z))
        o.scale = (s, s, s)
        o.rotation_euler = (0, 0, rot)
    proto.hide_render = True
forest['FarCard'].hide_render = True
for i in range(16):  # far ring of silhouette cards, as the visualizer will place them
    a = i / 16 * math.tau
    o = forest['FarCard'].copy()
    coll.objects.link(o)
    o.hide_render = False
    o.location = (math.cos(a) * 32, math.sin(a) * 32, 0)
    o.scale = (14, 14, 14)
    o.rotation_euler = (0, 0, a + math.pi / 2)

titania = load(os.path.join(models, 'titania-2k.glb'))['Titania']
rock_top = max((forest['Rock'].matrix_world @ v.co).z for v in forest['Rock'].data.vertices)
titania.location = (0, 0, rock_top + 0.5 + 0.80)  # hover 0.5 m; the mesh reaches 0.80 m below the pelvis

world = bpy.data.worlds.new('night')
world.use_nodes = True
background = world.node_tree.nodes['Background']
scene.world = world


def light(name, kind, energy, color, loc, target=(0, 0, 1.6)):
    data = bpy.data.lights.new(name, kind)
    data.energy, data.color = energy, color
    o = bpy.data.objects.new(name, data)
    coll.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


moon = light('Moon', 'SUN', 0.6, (0.55, 0.7, 1.0), (-6, 8, 14))
under = light('StrikeGlow', 'POINT', 60, (1.0, 0.75, 0.45), (0, 0.3, rock_top + 0.3))
scene.render.engine = 'BLENDER_EEVEE'
scene.eevee.taa_render_samples = 16
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.view_settings.view_transform = 'AgX'
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
coll.objects.link(cam)
scene.camera = cam
cam.data.lens = 35
cam.data.clip_end = 120


def shoot(name, loc, target, sky, moon_energy, under_energy):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    background.inputs[0].default_value = (*sky, 1)
    moon.data.energy, under.data.energy = moon_energy, under_energy
    scene.render.filepath = f'{prefix}_{name}.png'
    bpy.ops.render.render(write_still=True)


# The composed camera, three.js (-2.6, 2.4, 7.2) looking at (0, 1.9, 0), in Blender coords.
shoot('night', (-2.6, -7.2, 2.4), (0, 0, 1.9), (0.006, 0.012, 0.025), 0.6, 60)
shoot('inspect', (0, -1, 45), (0, 0, 0), (0.25, 0.3, 0.38), 3.0, 0)
