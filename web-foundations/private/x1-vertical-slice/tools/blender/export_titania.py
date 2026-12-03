"""Export Titania Prime, posed and baked, as web GLBs for Night Sanctuary.

Usage (from the app folder):
  blender -b --factory-startup --python tools/blender/export_titania.py -- <assets_root> <out_dir>
  <assets_root> = repository assets/night-sanctuary, <out_dir> = public/models

Derived from assets/night-sanctuary/downloads/titania-prime/levitate.py: same pose,
skirt weights and texture mapping. Then it bakes the pose into the mesh, drops the
armature, tags cloth vertices with a `_cloth` float attribute (glTF `_CLOTH`) and exports
titania-2k.glb and titania-1k.glb with Draco and JPEG textures.
"""
import bmesh
import bpy
import math
import os
import sys
from collections import Counter
from mathutils import Matrix, Vector

SOURCES = ['https://sketchfab.com/3d-models/348dfb02af7e4db48b591b0927321065']
SEATED_HEIGHT = 1.9  # metres, bounding-box height of the posed figure
root, out = sys.argv[sys.argv.index('--') + 1:][:2]
D = os.path.join(root, 'downloads/titania-prime')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.join(D, 'source/salto.fbx'))
arm = bpy.data.objects['Armature']
me = bpy.data.objects['cos']
arm.name, me.name = 'TitaniaRig', 'Titania'
arm.animation_data_clear()
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
vl = bpy.context.view_layer
vl.update()
P, W = arm.pose.bones, arm.matrix_world
Wi = W.inverted()

# ---------- mesh islands (rest pose)
bm = bmesh.new()
bm.from_mesh(me.data)
bm.verts.ensure_lookup_table()
seen, islands = set(), []
for v in bm.verts:
    if v.index in seen:
        continue
    stack, island = [v], []
    seen.add(v.index)
    while stack:
        x = stack.pop()
        island.append(x.index)
        for e in x.link_edges:
            o = e.other_vert(x)
            if o.index not in seen:
                seen.add(o.index)
                stack.append(o)
    islands.append(island)
bm.free()
group_name = {g.index: g.name for g in me.vertex_groups}


def dominant(island):
    weights = Counter()
    for j in island:
        for g in me.data.vertices[j].groups:
            weights[group_name[g.group]] += g.weight
    return weights.most_common(1)[0][0]


skirt = [c for c in islands if len(c) > 1000 and dominant(c) in ('CATRigLLeg1', 'CATRigRLeg1')]
panels = [c for c in islands if dominant(c).startswith('CATRigHub001Bone002')]
assert skirt and panels, 'cloth islands not found'
pelvis_group = me.vertex_groups['CATRigHub001']
for c in skirt:  # front skirt follows the pelvis more than the thighs: drapes over the lap
    for j in c:
        for gi, wt in [(g.group, g.weight) for g in me.data.vertices[j].groups]:
            me.vertex_groups[gi].add([j], wt * 0.45, 'REPLACE')
        pelvis_group.add([j], 0.55, 'ADD')

# ---------- pose (bone aiming, as in levitate.py)
def hw(n):
    return W @ P[n].head


def rot_about(bone, pivot, q):
    vl.update()
    R = Matrix.Translation(pivot) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pivot)
    P[bone].matrix = Wi @ R @ W @ P[bone].matrix
    vl.update()


def aim(bone, end, d):
    vl.update()
    h = hw(bone)
    rot_about(bone, h, (hw(end) - h).normalized().rotation_difference(Vector(d).normalized()))


def nrm(*v):
    return Vector(v).normalized()


for s in (1, -1):
    sd = 'L' if s > 0 else 'R'
    aim(f'CATRig{sd}Leg1', f'CATRig{sd}Leg2', nrm(0.72 * s, -0.62, -0.22))
    aim(f'CATRig{sd}Leg2', f'CATRig{sd}LegAnkle', nrm(-0.93 * s, -0.32 if s > 0 else -0.12, -0.06))
    aim(f'CATRig{sd}LegAnkle', f'CATRig{sd}LegDigit11', nrm(-0.55 * s, -0.15, -0.8))


def two_bone(sd, T, pole):
    S = hw(f'CATRig{sd}Arm11')
    a = (hw(f'CATRig{sd}Arm21') - S).length
    b = (hw(f'CATRig{sd}ArmPalm') - hw(f'CATRig{sd}Arm21')).length
    d = min((T - S).length, (a + b) * 0.995)
    u = (T - S).normalized()
    A = math.acos(max(-1, min(1, (a * a + d * d - b * b) / (2 * a * d))))
    p = Vector(pole)
    w = (p - p.dot(u) * u).normalized()
    E = S + a * (math.cos(A) * u + math.sin(A) * w)
    H = S + u * d
    for x, y in [('Arm11', 'Arm12'), ('Arm12', 'Arm21')]:
        aim(f'CATRig{sd}{x}', f'CATRig{sd}{y}', E - S)
    for x, y in [('Arm21', 'Arm22'), ('Arm22', 'Arm23'), ('Arm23', 'ArmPalm')]:
        aim(f'CATRig{sd}{x}', f'CATRig{sd}{y}', H - E)


for s in (1, -1):
    sd = 'L' if s > 0 else 'R'
    hip, knee = hw(f'CATRig{sd}Leg1'), hw(f'CATRig{sd}Leg2')
    two_bone(sd, hip + (knee - hip) * 0.72 + Vector((0, 0, 0.16)), (s, 0.35, 0.1))
    aim(f'CATRig{sd}ArmPalm', f'CATRig{sd}ArmDigit31', nrm(0.25 * s, -0.75, -0.6))

# Rest breeze on the cloth chain (levitate.py's breeze(14, 4)); the web shader adds motion.
PIV = 'CATRigHub001Bone002'
rot_about(PIV, hw(PIV), Matrix.Rotation(math.radians(14), 4, 'X').to_quaternion())
for child, s in [(PIV + 'Bone001', 1), (PIV + 'Bone002', -1)]:
    rot_about(child, hw(child), Matrix.Rotation(math.radians(4 * s), 4, 'Z').to_quaternion())
pelvis = hw('CATRigHub001').copy()

# ---------- textures (set2 -> titania1, set1 -> titania3; verified by render earlier)
T = os.path.join(D, 'textures')
for mname, s in [('titania1', 'set2'), ('titania3', 'set1')]:
    nt = bpy.data.materials[mname].node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    for n in [n for n in nt.nodes if n.type == 'TEX_IMAGE']:
        nt.nodes.remove(n)

    def img(k, non_color=False):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(T, f'{k}_{s}.jpeg'), check_existing=True)
        if non_color:
            t.image.colorspace_settings.name = 'Non-Color'
        return t

    nt.links.new(img('base_color').outputs[0], bsdf.inputs['Base Color'])
    nt.links.new(img('roughness', True).outputs[0], bsdf.inputs['Roughness'])
    nt.links.new(img('metallic', True).outputs[0], bsdf.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(img('normal', True).outputs[0], nm.inputs['Color'])
    nt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
    nt.links.new(img('emissive').outputs[0], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0  # the host scales emissive at runtime

# ---------- bake the pose into the mesh, then drop the armature
bpy.context.view_layer.objects.active = me
me.select_set(True)
for mod in [m for m in me.modifiers if m.type == 'ARMATURE']:
    bpy.ops.object.modifier_apply(modifier=mod.name)
world = me.matrix_world.copy()
me.parent = None
me.matrix_world = world
bpy.data.objects.remove(arm)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# ---------- `_cloth`: hang depth, 0 at the waist to 1 at the panel tips; skirt at half weight
coords = [me.matrix_world @ v.co for v in me.data.vertices]
cloth = [0.0] * len(coords)
for group, gain in [(panels, 1.0), (skirt, 0.5)]:
    zs = [coords[j].z for c in group for j in c]
    top, bottom = max(zs), min(zs)
    for c in group:
        for j in c:
            cloth[j] = gain * (top - coords[j].z) / max(top - bottom, 1e-6)
attr = me.data.attributes.new('_cloth', 'FLOAT', 'POINT')
attr.data.foreach_set('value', cloth)
for name in ('cloth_panels', 'cloth_skirt'):
    if name in me.vertex_groups:
        me.vertex_groups.remove(me.vertex_groups[name])

# ---------- scale to seated height, origin at the pelvis
zs = [c.z for c in coords]
k = SEATED_HEIGHT / (max(zs) - min(zs))
me.data.transform(Matrix.Translation(-pelvis))
me.data.transform(Matrix.Scale(k, 4))
me.data.update()
print('titania: verts', len(me.data.vertices), 'scale', round(k, 4), 'cloth verts', sum(1 for x in cloth if x > 0))

# ---------- export: 2k then 1k textures
os.makedirs(out, exist_ok=True)
for size, name in [(2048, 'titania-2k.glb'), (1024, 'titania-1k.glb')]:
    for image in bpy.data.images:
        if image.size[0] > size:
            image.scale(size, size)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out, name), export_format='GLB', use_selection=False,
        export_attributes=True, export_apply=True, export_animations=False, export_skins=False,
        export_image_format='JPEG', export_jpeg_quality=85,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_generic_quantization=10,
    )
    print('wrote', name, os.path.getsize(os.path.join(out, name)), 'bytes')
