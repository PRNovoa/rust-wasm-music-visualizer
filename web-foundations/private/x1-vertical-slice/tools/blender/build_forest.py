"""Build public/models/forest.glb for Night Sanctuary from CC0 / CC-BY sources.

Usage (from the app folder):
  blender -b --factory-startup --python tools/blender/build_forest.py -- <assets_root> <out_dir>
  <assets_root> = repository assets/night-sanctuary, <out_dir> = public/models

Named nodes the visualizer reads:
  Rock, Ground, HeroTree_1..5, TreeProto_A..C, FloraProto_A..C (material flora_glow),
  FarCard (alpha-tested trunk silhouettes) and Instances, whose extras hold, per prototype,
  a JSON array of [x, z, scale, rotY] in glTF/three.js coordinates (seed 427).
Prototypes sit at the origin with unit height, so an instance's scale is its height in m.
"""
import bmesh
import bpy
import json
import math
import os
import random
import sys
from mathutils import Matrix, Vector

SOURCES = [
    'https://sketchfab.com/3d-models/fir-tree-0965de5def1342cd8b8b1a0fa5643e27',
    'https://sketchfab.com/3d-models/spruce-tree-7a5db417827244d98827459bce0cc944',
    'https://sketchfab.com/3d-models/old-tree-3cb4d59eb4844dc4802480e9ee53785e',
    'https://sketchfab.com/3d-models/3-english-oak-set-quercus-robur-updated-750fac732a8c453e9dd748f1396275fa',
    'https://sketchfab.com/3d-models/fir-tree-3f39aa5485e94477a36b435f7a1a8b54',
    'https://sketchfab.com/3d-models/spruce-a50a5df3164246a5af97992cec33a143',
    'https://sketchfab.com/3d-models/pine-tree-d45218a3fab349e5b1de040f29e7b6f9',
    'https://polyhaven.com/a/rock_moss_set_01',
    'https://polyhaven.com/a/fern_02',
    'https://polyhaven.com/a/forest_ground_04',
]
SEED = 427
HERO_TRIS, PROTO_TRIS = 40000, 15000
TEXTURE_SIZE = 1024
# Composed camera (three.js coords) from the plan; trees are kept out of its view cone.
CAMERA, TARGET = Vector((-2.6, 2.4, 7.2)), Vector((0, 1.9, 0))

root, out = sys.argv[sys.argv.index('--') + 1:][:2]
DL = os.path.join(root, 'downloads')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection
vl = bpy.context.view_layer


def import_meshes(path):
    """Import a glTF and return its meshes, transforms applied, parents removed."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    vl.update()
    meshes = [o for o in new if o.type == 'MESH']
    for o in meshes:
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = world
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o)
    return meshes


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    vl.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = vl.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.name = obj.data.name = name
    return obj


def triangles(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def cap_triangles(obj, limit):
    tris = triangles(obj)
    if tris > limit:
        mod = obj.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = limit / tris * 0.98
        vl.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return triangles(obj)


def base_at_origin(obj, height=None):
    """Centre the footprint on the origin with the base at z=0; optionally scale to height."""
    xs, ys, zs = zip(*[v.co for v in obj.data.vertices])
    obj.data.transform(Matrix.Translation((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs))))
    if height:
        obj.data.transform(Matrix.Scale(height / (max(zs) - min(zs)), 4))
    obj.data.update()
    return obj


def alpha_clip(mat):
    """Leaves imported as BLEND become alpha-tested: the exporter writes alphaMode MASK."""
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf or not bsdf.inputs['Alpha'].is_linked:
        return
    link = bsdf.inputs['Alpha'].links[0]
    if link.from_node.type == 'MATH':
        return  # already the importer's MASK pattern
    less = nt.nodes.new('ShaderNodeMath')
    less.operation, less.inputs[1].default_value = 'LESS_THAN', 0.5
    one_minus = nt.nodes.new('ShaderNodeMath')
    one_minus.operation, one_minus.inputs[0].default_value = 'SUBTRACT', 1.0
    nt.links.new(link.from_socket, less.inputs[0])
    nt.links.new(less.outputs[0], one_minus.inputs[1])
    nt.links.new(one_minus.outputs[0], bsdf.inputs['Alpha'])


def tree(folder, name, limit, height=None):
    obj = join(import_meshes(os.path.join(DL, 'sketchfab', folder, 'scene.gltf')), name)
    for mat in obj.data.materials:
        alpha_clip(mat)
    tris = cap_triangles(obj, limit)
    print(name, folder, 'triangles', tris)
    return base_at_origin(obj, height)


# ---------- hero trees (real heights in metres) and instanced prototypes (unit height)
heroes = [
    tree('fir-georgeous', 'HeroTree_1', HERO_TRIS, 17),
    tree('spruce-georgeous', 'HeroTree_2', HERO_TRIS, 19),
    tree('old-tree-evolveduk', 'HeroTree_3', HERO_TRIS, 11),
]
oaks = join(import_meshes(os.path.join(DL, 'sketchfab/english-oak-set-yag1z/scene.gltf')), 'oaks')
for mat in oaks.data.materials:
    alpha_clip(mat)
vl.objects.active = oaks
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.data.objects if o.name.startswith('oaks')]
# The set is three trees in a row: cluster loose parts by their x centre.
centre = {o: sum((o.matrix_world @ v.co).x for v in o.data.vertices) / max(len(o.data.vertices), 1) for o in parts}
xs = sorted(centre.values())
gaps = sorted(range(1, len(xs)), key=lambda i: xs[i] - xs[i - 1])[-2:]
cuts = sorted(xs[i] for i in gaps)
groups = [[o for o in parts if (cuts[k - 1] if k else -math.inf) <= centre[o] < (cuts[k] if k < 2 else math.inf)] for k in range(3)]
groups.sort(key=lambda g: -sum(len(o.data.vertices) for o in g))
for i, group in enumerate(groups[:2]):
    obj = join(group, f'HeroTree_{4 + i}')
    print(obj.name, 'oak triangles', cap_triangles(obj, HERO_TRIS))
    heroes.append(base_at_origin(obj, 13 + i * 2))
for o in [o for g in groups[2:] for o in g]:
    bpy.data.objects.remove(o)

protos = {
    'TreeProto_A': tree('fir-evolveduk', 'TreeProto_A', PROTO_TRIS, 1),
    'TreeProto_B': tree('spruce-evolveduk', 'TreeProto_B', PROTO_TRIS, 1),
    'TreeProto_C': tree('pine-evolveduk', 'TreeProto_C', PROTO_TRIS, 1),
}

# ---------- rock under Titania: the broadest rock of the mossy set, flattened
rocks = import_meshes(os.path.join(DL, 'polyhaven/rock_moss_set_01/rock_moss_set_01_2k.gltf'))
def footprint(o):
    xs, ys, _ = zip(*[o.matrix_world @ v.co for v in o.data.vertices])
    return (max(xs) - min(xs)) * (max(ys) - min(ys))
rock = max(rocks, key=footprint)
for o in rocks:
    if o is not rock:
        bpy.data.objects.remove(o)
rock = join([rock], 'Rock')
print('Rock triangles', cap_triangles(rock, PROTO_TRIS))
base_at_origin(rock)
xs, ys, zs = zip(*[v.co for v in rock.data.vertices])
k = 2.6 / max(max(xs) - min(xs), max(ys) - min(ys))
rock.data.transform(Matrix.Diagonal((k, k, k * 0.55, 1)))  # low, wide seat: about 0.5-0.7 m tall

# ---------- glowing flora, built here (no suitable CC0 bioluminescent plant was found)
glow = bpy.data.materials.new('flora_glow')
glow.use_nodes = True
gb = glow.node_tree.nodes['Principled BSDF']
gb.inputs['Base Color'].default_value = (0.05, 0.25, 0.22, 1)
gb.inputs['Emission Color'].default_value = (0.35, 1.0, 0.85, 1)
gb.inputs['Emission Strength'].default_value = 2.0
stem_mat = bpy.data.materials.new('flora_stem')
stem_mat.use_nodes = True
sb = stem_mat.node_tree.nodes['Principled BSDF']
sb.inputs['Base Color'].default_value = (0.06, 0.07, 0.05, 1)
sb.inputs['Roughness'].default_value = 0.8
rng = random.Random(SEED)


def part(op, mat, **kw):
    op(**kw)
    o = bpy.context.object
    o.data.materials.append(mat)
    return o


def mushrooms(name):
    bits = []
    for _ in range(5):
        x, y, s = rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(0.6, 1.0)
        bits.append(part(bpy.ops.mesh.primitive_cylinder_add, stem_mat, vertices=8, radius=0.012 * s, depth=0.12 * s, location=(x, y, 0.06 * s)))
        cap = part(bpy.ops.mesh.primitive_uv_sphere_add, glow, segments=12, ring_count=6, radius=0.04 * s, location=(x, y, 0.12 * s))
        cap.scale.z = 0.45
        bits.append(cap)
    return base_at_origin(join(bits, name), 1)


def bulbs(name):
    bits = []
    for i in range(6):
        a = i / 6 * math.tau + rng.uniform(-0.3, 0.3)
        h, lean = rng.uniform(0.25, 0.45), rng.uniform(0.05, 0.12)
        stem = part(bpy.ops.mesh.primitive_cylinder_add, stem_mat, vertices=6, radius=0.006, depth=h, location=(math.cos(a) * lean / 2, math.sin(a) * lean / 2, h / 2))
        stem.rotation_euler = (math.sin(a) * -0.25, math.cos(a) * 0.25, 0)
        bits.append(stem)
        bits.append(part(bpy.ops.mesh.primitive_uv_sphere_add, glow, segments=8, ring_count=5, radius=0.02, location=(math.cos(a) * lean, math.sin(a) * lean, h)))
    return base_at_origin(join(bits, name), 1)


def glowing_fern(name):
    fern = import_meshes(os.path.join(DL, 'polyhaven/fern_02/fern_02_2k.gltf'))
    keep = max(fern, key=lambda o: len(o.data.vertices))  # one fern of the set
    for o in fern:
        if o is not keep:
            bpy.data.objects.remove(o)
    bits = [keep]
    for _ in range(8):  # spores hovering over the fronds
        bits.append(part(bpy.ops.mesh.primitive_uv_sphere_add, glow, segments=6, ring_count=4, radius=0.008,
                         location=(rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(0.15, 0.4))))
    obj = join(bits, name)
    cap_triangles(obj, PROTO_TRIS)
    return base_at_origin(obj, 1)


protos['FloraProto_A'] = mushrooms('FloraProto_A')
protos['FloraProto_B'] = bulbs('FloraProto_B')
protos['FloraProto_C'] = glowing_fern('FloraProto_C')

# ---------- ground: 60 x 60 m terrain, flat clearing, gentle rise outside, tiled forest floor
size, n = 60, 96
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=n, y_segments=n, size=size / 2)
for v in bm.verts:
    r = math.hypot(v.co.x, v.co.y)
    v.co.z = 0.25 * math.sin(v.co.x * 0.31) * math.cos(v.co.y * 0.27) * min(1, r / 8) + max(0, r - 9) * 0.06
uv = bm.loops.layers.uv.new()
for f in bm.faces:
    for loop in f.loops:
        loop[uv].uv = (loop.vert.co.x / 5, loop.vert.co.y / 5)  # one texture tile per 5 m
ground_mesh = bpy.data.meshes.new('Ground')
bm.to_mesh(ground_mesh)
bm.free()
ground = bpy.data.objects.new('Ground', ground_mesh)
coll.objects.link(ground)
gm = bpy.data.materials.new('forest_floor')
gm.use_nodes = True
nt = gm.node_tree
bsdf = nt.nodes['Principled BSDF']
TEX = os.path.join(DL, 'polyhaven/forest_ground_04/textures')


def texture(file, non_color=False):
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(os.path.join(TEX, file))
    if non_color:
        t.image.colorspace_settings.name = 'Non-Color'
    return t


nt.links.new(texture('forest_ground_04_diff_2k.jpg').outputs[0], bsdf.inputs['Base Color'])
nt.links.new(texture('forest_ground_04_rough_2k.jpg', True).outputs[0], bsdf.inputs['Roughness'])
normal = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(texture('forest_ground_04_nor_gl_2k.jpg', True).outputs[0], normal.inputs['Color'])
nt.links.new(normal.outputs[0], bsdf.inputs['Normal'])
ground_mesh.materials.append(gm)

# ---------- far card: generated trunk silhouettes, alpha-tested
W, H = 1024, 512
pixels = [0.0] * (W * H * 4)
for _ in range(26):
    cx, width, lean = rng.uniform(0, W), rng.uniform(6, 26), rng.uniform(-0.04, 0.04)
    shade = rng.uniform(0.015, 0.035)
    for y in range(H):
        half = width / 2 * (1 + 0.6 * (1 - y / H) ** 3)  # roots flare at the base
        x0 = cx + lean * y
        for x in range(int(x0 - half), int(x0 + half) + 1):
            if 0 <= x < W:
                i = (y * W + x) * 4
                pixels[i:i + 4] = [shade, shade * 1.2, shade * 1.5, 1.0]
card_image = bpy.data.images.new('far_trunks', W, H, alpha=True)
card_image.pixels = pixels
card_image.pack()
bpy.ops.mesh.primitive_plane_add(size=1)
card = bpy.context.object
card.name = card.data.name = 'FarCard'
card.data.transform(Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Diagonal((2, 1, 1, 1)) @ Matrix.Translation((0, 0.5, 0)))
cm = bpy.data.materials.new('far_card')
cm.use_nodes = True
cn = cm.node_tree
tex = cn.nodes.new('ShaderNodeTexImage')
tex.image = card_image
cb = cn.nodes['Principled BSDF']
cn.links.new(tex.outputs['Color'], cb.inputs['Base Color'])
cn.links.new(tex.outputs['Alpha'], cb.inputs['Alpha'])
cb.inputs['Roughness'].default_value = 1.0
card.data.materials.append(cm)
alpha_clip(cm)

# ---------- placement (three.js coords: x right, z toward the camera), seed 427
place = random.Random(SEED)


def blocks_view(x, z, margin):
    """True when (x, z) is in front of the subject and within `margin` of the camera ray."""
    cam, tgt = Vector((CAMERA.x, CAMERA.z)), Vector((TARGET.x, TARGET.z))
    d = tgt - cam
    t = max(0.0, min(1.0, (Vector((x, z)) - cam).dot(d) / d.length_squared))
    return (Vector((x, z)) - (cam + d * t)).length < margin + 2.0 * (1 - t)


def scatter(count, r_min, r_max, scale, margin, camera_clear=0.0):
    out_ = []
    while len(out_) < count:
        a, r = place.uniform(0, math.tau), math.sqrt(place.uniform(r_min ** 2, r_max ** 2))
        x, z = round(r * math.cos(a), 2), round(r * math.sin(a), 2)
        near_camera = math.hypot(x - CAMERA.x, z - CAMERA.z) < camera_clear  # low branches reach in
        if near_camera or blocks_view(x, z, margin) or any(math.hypot(x - p[0], z - p[1]) < 1.2 for p in out_):
            continue
        out_.append([x, z, round(place.uniform(*scale), 2), round(place.uniform(0, math.tau), 3)])
    return out_


instances = {
    'TreeProto_A': scatter(60, 7, 28, (9, 15), 2.5, 7),
    'TreeProto_B': scatter(60, 7, 28, (10, 17), 2.5, 7),
    'TreeProto_C': scatter(40, 9, 28, (12, 18), 2.5, 7),
    'FloraProto_A': scatter(40, 1.8, 10, (0.1, 0.2), 0.6),  # mushroom clusters, 10-20 cm
    'FloraProto_B': scatter(30, 2, 10, (0.3, 0.5), 0.6),  # glowing bulb stalks
    'FloraProto_C': scatter(30, 2.2, 12, (0.4, 0.8), 0.8),  # ferns with spores
}
holder = bpy.data.objects.new('Instances', None)
coll.objects.link(holder)
for key, rows in instances.items():
    holder[key] = json.dumps(rows)
holder['format'] = '[x, z, scale, rotY] per instance, three.js coordinates; scale = height in m'

# Hero trees behind and beside her (three.js x, z); canopies reach ~4 m, so keep that margin.
for obj, (x, z, rot) in zip(heroes, [(-4.5, -3.5, 0.4), (4.8, -4.2, 1.9), (-7.5, -1.5, 2.8), (7.5, -1.0, 4.0), (0.6, -7.5, 5.1)]):
    assert not blocks_view(x, z, 4.0), obj.name
    obj.location = (x, -z, 0)  # Blender y = -three z
    obj.rotation_euler.z = rot
for obj in [*protos.values(), card]:
    obj.location = (0, 0, 0)

# ---------- export
for image in bpy.data.images:
    if image.size[0] > TEXTURE_SIZE:
        image.scale(TEXTURE_SIZE, max(1, image.size[1] * TEXTURE_SIZE // image.size[0]))
os.makedirs(out, exist_ok=True)
path = os.path.join(out, 'forest.glb')
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', export_extras=True, export_apply=True,
    export_animations=False, export_cameras=False, export_lights=False,
    export_image_format='WEBP', export_image_quality=80,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
)
print('wrote forest.glb', os.path.getsize(path), 'bytes')
