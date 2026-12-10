"""
Procedural generator for 'El Pulso de la Cancha' (Realistic-Stylized Basketball Visualizer).
Compatible with Blender 4.2+ (bpy) via headless CLI or Blender MCP.

Generates:
  1. Regulation-proportioned maple hardwood half-court deck (`Court_Floor`) + crisp white
     FIBA/NBA court markings (`Court_Lines`) with planar court UVs.
  2. Pro arena stanchion (`Hoop_Structure`), translucent tempered glass backboard (`Hoop_Glass`),
     white shooter's square & border (`Hoop_BoardLines`), orange breakaway rim (`Hoop_RimNet`),
     and white woven 12-loop nylon net (`Hoop_Net`).
  3. Authentic 8-panel basketball (`Basketball_Ball` with recessed channels + `Basketball_Seams`
     following exact orthogonal meridians and spherical 8-panel oval curve in matte black rubber).
  4. Realistic-stylized articulated basketball player (`Player_Root` hierarchy) with warm skin,
     sculpted face (jaw, nose, brow, ears), short fade haircut, headband, sleeveless jersey
     with exposed skin shoulders and 3D number '23', tailored shorts, crew socks, detailed
     high-top sneakers, and anatomical hands aligned for 2-bone IK dribbling.

Strict triangle budget: <= 15,000 triangles total.
"""

import json
import math
import os
import bmesh
import bpy
from mathutils import Vector

import sys

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_PATH = os.path.join(PROJECT_ROOT, "assets", "pulso_cancha.blend")
GLB_PATH = os.path.join(PROJECT_ROOT, "public", "models", "pulso_cancha.glb")

MAX_TRIANGLE_BUDGET = 15000
DRIBBLE_SPOT_X = 0.0
DRIBBLE_SPOT_Z = 0.52

# Planar court UV bounds (meters in Three.js X, Z)
COURT_MIN_X = -5.2
COURT_MAX_X = 5.2
COURT_MIN_Z = -5.0
COURT_MAX_Z = 4.2


def gl(x: float, y: float, z: float) -> Vector:
    """Convert Three.js Y-up (x right, y up, z forward) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def clear_scene() -> None:
    if bpy.ops.object.mode_set.poll():
        bpy.ops.object.mode_set(mode="OBJECT")
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.lights,
        bpy.data.cameras,
    ):
        for block in list(collection):
            collection.remove(block)


def make_material(
    name: str,
    base_color: tuple[float, float, float, float],
    roughness: float,
    metallic: float = 0.04,
    emission_color: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 1.0:
        mat.blend_method = "BLEND"
    if emission_color is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emission_color
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = base_color
    return mat


def add_lofted_tube_gl(
    bm: bmesh.types.BMesh,
    sections: list[tuple[tuple[float, float, float], float, float]],
    segments: int = 12,
    cap_start: bool = True,
    cap_end: bool = True,
    yaw_rad: float = 0.0,
    profile_fn=None,
) -> None:
    rings: list[list[bmesh.types.BMVert]] = []
    cos_y = math.cos(yaw_rad)
    sin_y = math.sin(yaw_rad)

    for sec_idx, ((cx, cy, cz), rx, rz) in enumerate(sections):
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            scale_r = profile_fn(sec_idx, ang) if profile_fn is not None else 1.0
            lx = math.cos(ang) * rx * scale_r
            lz = math.sin(ang) * rz * scale_r
            wx = cx + lx * cos_y + lz * sin_y
            wz = cz - lx * sin_y + lz * cos_y
            ring.append(bm.verts.new(gl(wx, cy, wz)))
        rings.append(ring)

    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start and rings:
        c0 = sections[0][0]
        v_start = bm.verts.new(gl(c0[0], c0[1], c0[2]))
        for s in range(segments):
            sn = (s + 1) % segments
            bm.faces.new((v_start, rings[0][sn], rings[0][s]))

    if cap_end and rings:
        ce = sections[-1][0]
        v_end = bm.verts.new(gl(ce[0], ce[1], ce[2]))
        for s in range(segments):
            sn = (s + 1) % segments
            bm.faces.new((v_end, rings[-1][s], rings[-1][sn]))


def add_ellipsoid_gl(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    u_segments: int = 12,
    v_segments: int = 8,
) -> None:
    cx, cy, cz = center
    rx, ry, rz = radii
    top_v = bm.verts.new(gl(cx, cy + ry, cz))
    bot_v = bm.verts.new(gl(cx, cy - ry, cz))
    rings: list[list[bmesh.types.BMVert]] = []

    for iv in range(1, v_segments):
        phi = (iv / v_segments) * math.pi
        sin_p = math.sin(phi)
        cos_p = math.cos(phi)
        ring: list[bmesh.types.BMVert] = []
        for iu in range(u_segments):
            theta = (iu / u_segments) * math.tau
            x = cx + rx * sin_p * math.cos(theta)
            y = cy + ry * cos_p
            z = cz + rz * sin_p * math.sin(theta)
            ring.append(bm.verts.new(gl(x, y, z)))
        rings.append(ring)

    for iu in range(u_segments):
        iun = (iu + 1) % u_segments
        bm.faces.new((top_v, rings[0][iun], rings[0][iu]))
        bm.faces.new((bot_v, rings[-1][iu], rings[-1][iun]))

    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for iu in range(u_segments):
            iun = (iu + 1) % u_segments
            bm.faces.new((r0[iu], r0[iun], r1[iun], r1[iu]))


def add_box_gl(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    yaw_rad: float = 0.0,
) -> None:
    cx, cy, cz = center
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    cos_y = math.cos(yaw_rad)
    sin_y = math.sin(yaw_rad)
    corners_local = [
        (-hx, -hy, -hz),
        (hx, -hy, -hz),
        (hx, -hy, hz),
        (-hx, -hy, hz),
        (-hx, hy, -hz),
        (hx, hy, -hz),
        (hx, hy, hz),
        (-hx, hy, hz),
    ]
    verts = []
    for lx, ly, lz in corners_local:
        wx = cx + lx * cos_y + lz * sin_y
        wz = cz - lx * sin_y + lz * cos_y
        verts.append(bm.verts.new(gl(wx, cy + ly, wz)))

    for q in (
        (0, 1, 2, 3),
        (4, 7, 6, 5),
        (3, 2, 6, 7),
        (1, 0, 4, 5),
        (1, 5, 6, 2),
        (0, 3, 7, 4),
    ):
        bm.faces.new([verts[idx] for idx in q])


def add_pipe_along_points_gl(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radius: float,
    sides: int = 6,
    closed: bool = False,
) -> None:
    count = len(points)
    if count < 2:
        return
    pts = [Vector(p) for p in points]
    rings: list[list[bmesh.types.BMVert]] = []

    for i in range(count):
        if closed:
            tangent = (pts[(i + 1) % count] - pts[(i - 1) % count]).normalized()
        elif i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == count - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()

        ref = Vector((0.0, 1.0, 0.0)) if abs(tangent.y) < 0.92 else Vector((1.0, 0.0, 0.0))
        normal = tangent.cross(ref).normalized()
        binormal = tangent.cross(normal).normalized()

        ring: list[bmesh.types.BMVert] = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            offset = normal * (math.cos(ang) * radius) + binormal * (math.sin(ang) * radius)
            p = pts[i] + offset
            ring.append(bm.verts.new(gl(p.x, p.y, p.z)))
        rings.append(ring)

    ring_pairs = count if closed else count - 1
    for i in range(ring_pairs):
        r0 = rings[i]
        r1 = rings[(i + 1) % count]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if not closed:
        v0 = bm.verts.new(gl(pts[0].x, pts[0].y, pts[0].z))
        ve = bm.verts.new(gl(pts[-1].x, pts[-1].y, pts[-1].z))
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((v0, rings[0][sn], rings[0][s]))
            bm.faces.new((ve, rings[-1][s], rings[-1][sn]))


def tag_new_faces_uv(
    bm: bmesh.types.BMesh,
    prev_face_count: int,
    phase_u: float,
    v_fn=None,
) -> None:
    """Encode per-spectator normalized phase in UV.x and vertical reach in UV.y on newly added faces."""
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    bm.faces.ensure_lookup_table()
    for f_idx in range(prev_face_count, len(bm.faces)):
        for loop in bm.faces[f_idx].loops:
            co = loop.vert.co
            tx, ty, tz = co.x, co.z, -co.y
            v_val = v_fn(tx, ty, tz) if v_fn is not None else 1.0
            loop[uv_layer].uv = (phase_u, max(0.0, min(1.0, v_val)))


def finalize_object(
    name: str,
    bm: bmesh.types.BMesh,
    material: bpy.types.Material,
    location_gl: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: bpy.types.Object | None = None,
    smooth_shading: bool = True,
    uv_mode: str = "object",
) -> bpy.types.Object:
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = smooth_shading

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if uv_mode != "preserve" or "UVMap" not in mesh.uv_layers:
        uv_layer = (
            mesh.uv_layers["UVMap"].data
            if "UVMap" in mesh.uv_layers
            else mesh.uv_layers.new(name="UVMap").data
        )
        span_x = COURT_MAX_X - COURT_MIN_X
        span_z = COURT_MAX_Z - COURT_MIN_Z
        for poly in mesh.polygons:
            for loop_idx in poly.loop_indices:
                co = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
                tx, ty, tz = co.x, co.z, -co.y
                if uv_mode == "court":
                    u_norm = max(0.0, min(1.0, (tx - COURT_MIN_X) / span_x))
                    v_norm = max(0.0, min(1.0, (tz - COURT_MIN_Z) / span_z))
                    uv_layer[loop_idx].uv = (u_norm, 1.0 - v_norm)
                elif uv_mode == "sphere":
                    r = max(1e-5, math.sqrt(tx * tx + ty * ty + tz * tz))
                    u_norm = (math.atan2(tz, tx) / math.tau) + 0.5
                    v_norm = math.acos(max(-1.0, min(1.0, ty / r))) / math.pi
                    uv_layer[loop_idx].uv = (u_norm, 1.0 - v_norm)
                else:
                    u_norm = (math.atan2(tz, tx) / math.tau) + 0.5
                    v_norm = max(0.0, min(1.0, (ty + 0.5) / 4.2))
                    uv_layer[loop_idx].uv = (u_norm, 1.0 - v_norm)

    mesh.materials.append(material)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = gl(*location_gl)
    if parent is not None:
        obj.parent = parent
    bpy.context.collection.objects.link(obj)
    return obj


def build_court_floor(mat: bpy.types.Material) -> bpy.types.Object:
    """Solid rectangular maple hardwood half-court deck with beveled arena edge."""
    bm = bmesh.new()
    nx, nz = 8, 8
    grid: list[list[bmesh.types.BMVert]] = []
    for iz in range(nz + 1):
        tz = iz / nz
        z = COURT_MIN_Z + tz * (COURT_MAX_Z - COURT_MIN_Z)
        row: list[bmesh.types.BMVert] = []
        for ix in range(nx + 1):
            tx = ix / nx
            x = COURT_MIN_X + tx * (COURT_MAX_X - COURT_MIN_X)
            row.append(bm.verts.new(gl(x, 0.0, z)))
        grid.append(row)

    for iz in range(nz):
        for ix in range(nx):
            v00 = grid[iz][ix]
            v10 = grid[iz][ix + 1]
            v11 = grid[iz + 1][ix + 1]
            v01 = grid[iz + 1][ix]
            bm.faces.new((v00, v01, v11, v10))

    # Architectural stage skirt around perimeter so edge reads as thick wood/steel deck
    skirt_y = -0.10
    perim_top = (
        [grid[0][ix] for ix in range(nx)]
        + [grid[iz][nx] for iz in range(nz)]
        + [grid[nz][ix] for ix in range(nx, 0, -1)]
        + [grid[iz][0] for iz in range(nz, 0, -1)]
    )
    perim_bot = []
    for vt in perim_top:
        tx, _, tz = vt.co.x, vt.co.z, -vt.co.y
        perim_bot.append(bm.verts.new(gl(tx, skirt_y, tz)))

    plen = len(perim_top)
    for i in range(plen):
        inext = (i + 1) % plen
        bm.faces.new((perim_top[i], perim_bot[i], perim_bot[inext], perim_top[inext]))

    return finalize_object("Court_Floor", bm, mat, smooth_shading=False, uv_mode="court")


def add_flat_strip_gl(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float],
    p1: tuple[float, float],
    width: float = 0.05,
    y: float = 0.003,
    subdivs: int = 8,
) -> None:
    dx = p1[0] - p0[0]
    dz = p1[1] - p0[1]
    length = math.hypot(dx, dz)
    if length < 1e-5:
        return
    nx = -dz / length * (width * 0.5)
    nz = dx / length * (width * 0.5)

    rows = []
    for i in range(subdivs + 1):
        t = i / subdivs
        cx = p0[0] + dx * t
        cz = p0[1] + dz * t
        rows.append((bm.verts.new(gl(cx - nx, y, cz - nz)), bm.verts.new(gl(cx + nx, y, cz + nz))))

    for i in range(subdivs):
        a0, b0 = rows[i]
        a1, b1 = rows[i + 1]
        bm.faces.new((a0, b0, b1, a1))


def add_flat_arc_gl(
    bm: bmesh.types.BMesh,
    center: tuple[float, float],
    radius: float,
    ang_start: float,
    ang_end: float,
    segments: int,
    width: float = 0.05,
    y: float = 0.003,
) -> None:
    r_in = radius - width * 0.5
    r_out = radius + width * 0.5
    rows = []
    for i in range(segments + 1):
        t = i / segments
        ang = ang_start + (ang_end - ang_start) * t
        ca, sa = math.cos(ang), math.sin(ang)
        v_in = bm.verts.new(gl(center[0] + ca * r_in, y, center[1] + sa * r_in))
        v_out = bm.verts.new(gl(center[0] + ca * r_out, y, center[1] + sa * r_out))
        rows.append((v_in, v_out))

    for i in range(segments):
        a0, b0 = rows[i]
        a1, b1 = rows[i + 1]
        bm.faces.new((a0, b0, b1, a1))


def build_court_lines(mat: bpy.types.Material) -> bpy.types.Object:
    bm = bmesh.new()
    # Regulation-style half-court boundary (baseline z=-4.20, sidelines x=+-4.40, half-court line z=+3.70)
    add_flat_strip_gl(bm, (-4.40, -4.20), (4.40, -4.20), subdivs=14)
    add_flat_strip_gl(bm, (-4.40, -4.20), (-4.40, 3.70), subdivs=14)
    add_flat_strip_gl(bm, (4.40, -4.20), (4.40, 3.70), subdivs=14)
    add_flat_strip_gl(bm, (-4.40, 3.70), (4.40, 3.70), subdivs=14)

    # Painted Key / Free-Throw Lane ("La Pintura")
    add_flat_strip_gl(bm, (-1.45, -4.20), (-1.45, -0.45), subdivs=10)
    add_flat_strip_gl(bm, (1.45, -4.20), (1.45, -0.45), subdivs=10)
    add_flat_strip_gl(bm, (-1.45, -0.45), (1.45, -0.45), subdivs=8)

    # Lane neutral-zone block & hash marks (authentic basketball lane ticks!)
    add_flat_strip_gl(bm, (-1.68, -3.15), (-1.45, -3.15), width=0.14, subdivs=1)
    add_flat_strip_gl(bm, (1.45, -3.15), (1.68, -3.15), width=0.14, subdivs=1)
    for hz in (-2.55, -1.95, -1.35):
        add_flat_strip_gl(bm, (-1.65, hz), (-1.45, hz), subdivs=1)
        add_flat_strip_gl(bm, (1.45, hz), (1.65, hz), subdivs=1)

    # Top of Key solid semicircle (+Z) + NBA-style dashed inner semicircle (-Z)
    add_flat_arc_gl(bm, (0.0, -0.45), 1.18, 0.0, math.pi, 24)
    for d in range(7):
        a0 = math.pi + (d + 0.18) * (math.pi / 7.0)
        a1 = math.pi + (d + 0.82) * (math.pi / 7.0)
        add_flat_arc_gl(bm, (0.0, -0.45), 1.18, a0, a1, 3)

    # Restricted area arc + backboard projection lines under basket
    add_flat_strip_gl(bm, (-0.85, -3.55), (-0.85, -3.22), subdivs=2)
    add_flat_strip_gl(bm, (0.85, -3.55), (0.85, -3.22), subdivs=2)
    add_flat_arc_gl(bm, (0.0, -3.22), 0.85, 0.0, math.pi, 20)

    # Regulation-proportioned Three-Point Line (corner straights + front arc)
    hoop_z = -3.22
    arc_r = 4.45
    corner_x = 3.85
    dz_corner = math.sqrt(max(0.01, arc_r * arc_r - corner_x * corner_x))
    z_join = hoop_z + dz_corner
    add_flat_strip_gl(bm, (-corner_x, -4.20), (-corner_x, z_join), subdivs=6)
    add_flat_strip_gl(bm, (corner_x, -4.20), (corner_x, z_join), subdivs=6)
    ang0 = math.atan2(dz_corner, corner_x)
    ang1 = math.pi - ang0
    add_flat_arc_gl(bm, (0.0, hoop_z), arc_r, ang0, ang1, 38)

    # Center court half-circle at z = +3.70
    add_flat_arc_gl(bm, (0.0, 3.70), 1.15, math.pi, math.tau, 22)

    return finalize_object("Court_Lines", bm, mat, smooth_shading=False, uv_mode="court")


def build_hoop(
    mat_struct: bpy.types.Material,
    mat_glass: bpy.types.Material,
    mat_board_lines: bpy.types.Material,
    mat_rim: bpy.types.Material,
    mat_net: bpy.types.Material,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    bm_s = bmesh.new()
    # Heavy arena base pad + protective pole cushion + angled steel boom arm
    add_box_gl(bm_s, (0.0, 0.22, -4.60), (0.58, 0.44, 0.72))
    add_box_gl(bm_s, (0.0, 1.18, -4.52), (0.28, 1.50, 0.30))  # Padded safety column
    boom_pts = [
        (0.0, 1.90, -4.50),
        (0.0, 2.85, -4.42),
        (0.0, 3.35, -4.12),
        (0.0, 3.44, -3.55),
    ]
    add_pipe_along_points_gl(bm_s, boom_pts, radius=0.082, sides=10)
    for sx in (-0.58, 0.58):
        add_pipe_along_points_gl(bm_s, [(0.0, 3.00, -4.32), (sx, 3.06, -3.54)], radius=0.028, sides=6)
        add_pipe_along_points_gl(bm_s, [(0.0, 3.38, -3.96), (sx, 3.76, -3.54)], radius=0.028, sides=6)

    # Brushed steel outer frame around tempered glass backboard (1.82m x 1.07m centered at y=3.40, z=-3.50)
    add_box_gl(bm_s, (0.0, 3.925, -3.50), (1.84, 0.045, 0.055))
    add_box_gl(bm_s, (0.0, 2.875, -3.50), (1.84, 0.045, 0.055))
    add_box_gl(bm_s, (-0.90, 3.40, -3.50), (0.045, 1.09, 0.055))
    add_box_gl(bm_s, (0.90, 3.40, -3.50), (0.045, 1.09, 0.055))
    # Lower backboard safety padding
    add_box_gl(bm_s, (0.0, 2.845, -3.50), (1.85, 0.05, 0.075))
    hoop_struct = finalize_object("Hoop_Structure", bm_s, mat_struct, smooth_shading=True)

    # Translucent Tempered Glass Pane (child of Hoop_Structure)
    bm_g = bmesh.new()
    add_box_gl(bm_g, (0.0, 3.40, -3.50), (1.76, 1.00, 0.024))
    finalize_object("Hoop_Glass", bm_g, mat_glass, parent=hoop_struct, smooth_shading=False)

    # Crisp White Backboard Border + Shooter's Square (child of Hoop_Structure)
    bm_bl = bmesh.new()
    bz = -3.482
    # Shooter's square (0.59m x 0.45m)
    add_box_gl(bm_bl, (0.0, 3.12, bz), (0.59, 0.036, 0.008))
    add_box_gl(bm_bl, (0.0, 3.55, bz), (0.59, 0.036, 0.008))
    add_box_gl(bm_bl, (-0.28, 3.335, bz), (0.036, 0.465, 0.008))
    add_box_gl(bm_bl, (0.28, 3.335, bz), (0.036, 0.465, 0.008))
    # Inner white perimeter border on glass
    add_box_gl(bm_bl, (0.0, 3.87, bz), (1.72, 0.032, 0.008))
    add_box_gl(bm_bl, (0.0, 2.93, bz), (1.72, 0.032, 0.008))
    add_box_gl(bm_bl, (-0.845, 3.40, bz), (0.032, 0.97, 0.008))
    add_box_gl(bm_bl, (0.845, 3.40, bz), (0.032, 0.97, 0.008))
    finalize_object("Hoop_BoardLines", bm_bl, mat_board_lines, parent=hoop_struct, smooth_shading=False)

    # Breakaway Orange Steel Rim at exact regulation height (0, 3.05, -3.22)
    bm_r = bmesh.new()
    add_box_gl(bm_r, (0.0, -0.025, -0.215), (0.15, 0.10, 0.11))
    rim_pts = [
        (math.cos(i / 32 * math.tau) * 0.228, 0.0, math.sin(i / 32 * math.tau) * 0.228)
        for i in range(32)
    ]
    add_pipe_along_points_gl(bm_r, rim_pts, radius=0.014, sides=8, closed=True)
    hoop_rim = finalize_object(
        "Hoop_RimNet",
        bm_r,
        mat_rim,
        location_gl=(0.0, 3.05, -3.22),
        smooth_shading=True,
    )

    # Realistic White Woven 12-Loop Nylon Net (child of Hoop_RimNet)
    bm_n = bmesh.new()
    loops = 12
    levels = 6
    for s in range(loops):
        for direction in (-1.0, 1.0):
            pts = []
            for lv in range(levels):
                t = lv / (levels - 1)
                #Zig-zag diamond weave: alternates cleanly at each knot row!
                zig = (lv * 0.5) * direction
                ang = ((s + zig) / loops) * math.tau
                # Classic hourglass taper of a real nylon basketball net
                rad = 0.218 * (1.0 - 0.43 * math.sin(t * math.pi * 0.82))
                ny = -0.015 - 0.43 * t
                pts.append((math.cos(ang) * rad, ny, math.sin(ang) * rad))
            add_pipe_along_points_gl(bm_n, pts, radius=0.0046, sides=4, closed=False)
    finalize_object("Hoop_Net", bm_n, mat_net, parent=hoop_rim, smooth_shading=True)

    return hoop_struct, hoop_rim


def build_basketball(
    mat_ball: bpy.types.Material, mat_seams: bpy.types.Material
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """
    Authentic 8-panel FIBA/NBA basketball:
      - Seam 1: Great circle X = 0
      - Seam 2: Great circle Y = 0 (crosses X = 0 orthogonally at Z = +-R)
      - Seam 3: Exact unit-sphere 8-panel curve
          u(t) = (a cos t - b cos 3t, a sin t + b sin 3t, 2*sqrt(ab) cos 2t)
        with a = 0.73, b = 0.27 (a + b = 1 -> |u(t)| === 1, crosses X=0 and Y=0 at 90 deg!)
    """
    radius = 0.122
    a_coef = 0.73
    b_coef = 0.27
    c_coef = 2.0 * math.sqrt(a_coef * b_coef)

    # Pre-sample Seam 3 on unit sphere for fast groove indentation on the orange leather mesh
    seam3_unit: list[Vector] = []
    sample_count = 120
    for i in range(sample_count):
        t = (i / sample_count) * math.tau
        ux = a_coef * math.cos(t) - b_coef * math.cos(3.0 * t)
        uy = a_coef * math.sin(t) + b_coef * math.sin(3.0 * t)
        uz = c_coef * math.cos(2.0 * t)
        seam3_unit.append(Vector((ux, uy, uz)).normalized())

    def groove_depth(nx: float, ny: float, nz: float) -> float:
        d1 = abs(nx)  # distance to X=0 plane
        d2 = abs(ny)  # distance to Y=0 plane
        nvec = Vector((nx, ny, nz))
        d3 = min((nvec - sv).length for sv in seam3_unit)
        d_min = min(d1, d2, d3)
        width = 0.042
        if d_min >= width:
            return 0.0
        q = 1.0 - d_min / width
        return 0.0024 * (q * q)

    # Build high-resolution sphere with recessed 8-panel grooves
    bm_b = bmesh.new()
    u_segs = 32
    v_segs = 20
    top_v = bm_b.verts.new(gl(0.0, radius - groove_depth(0.0, 1.0, 0.0), 0.0))
    bot_v = bm_b.verts.new(gl(0.0, -(radius - groove_depth(0.0, -1.0, 0.0)), 0.0))
    rings: list[list[bmesh.types.BMVert]] = []

    for iv in range(1, v_segs):
        phi = (iv / v_segs) * math.pi
        sp, cp = math.sin(phi), math.cos(phi)
        ring: list[bmesh.types.BMVert] = []
        for iu in range(u_segs):
            theta = (iu / u_segs) * math.tau
            nx = sp * math.cos(theta)
            ny = cp
            nz = sp * math.sin(theta)
            r_local = radius - groove_depth(nx, ny, nz)
            ring.append(bm_b.verts.new(gl(nx * r_local, ny * r_local, nz * r_local)))
        rings.append(ring)

    for iu in range(u_segs):
        iun = (iu + 1) % u_segs
        bm_b.faces.new((top_v, rings[0][iun], rings[0][iu]))
        bm_b.faces.new((bot_v, rings[-1][iu], rings[-1][iun]))

    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for iu in range(u_segs):
            iun = (iu + 1) % u_segs
            bm_b.faces.new((r0[iu], r0[iun], r1[iun], r1[iu]))

    ball_obj = finalize_object(
        "Basketball_Ball",
        bm_b,
        mat_ball,
        location_gl=(DRIBBLE_SPOT_X, radius, DRIBBLE_SPOT_Z),
        smooth_shading=True,
        uv_mode="sphere",
    )

    # Flush matte-black rubber seam ribs nestled inside the recessed grooves
    sr = radius - 0.0005
    seam_tube_r = 0.0022
    bm_s = bmesh.new()
    steps = 48

    # Seam 1: X = 0 meridian
    s1_pts = [(0.0, math.cos(i / steps * math.tau) * sr, math.sin(i / steps * math.tau) * sr) for i in range(steps)]
    add_pipe_along_points_gl(bm_s, s1_pts, radius=seam_tube_r, sides=4, closed=True)

    # Seam 2: Y = 0 equator
    s2_pts = [(math.cos(i / steps * math.tau) * sr, 0.0, math.sin(i / steps * math.tau) * sr) for i in range(steps)]
    add_pipe_along_points_gl(bm_s, s2_pts, radius=seam_tube_r, sides=4, closed=True)

    # Seam 3: Exact 8-panel oval curve
    steps_oval = 68
    s3_pts = []
    for i in range(steps_oval):
        t = (i / steps_oval) * math.tau
        ux = a_coef * Math_cos(t) if False else a_coef * math.cos(t) - b_coef * math.cos(3.0 * t)
        uy = a_coef * math.sin(t) + b_coef * math.sin(3.0 * t)
        uz = c_coef * math.cos(2.0 * t)
        v = Vector((ux, uy, uz)).normalized() * sr
        s3_pts.append((v.x, v.y, v.z))
    add_pipe_along_points_gl(bm_s, s3_pts, radius=seam_tube_r, sides=4, closed=True)

    seams_obj = finalize_object(
        "Basketball_Seams",
        bm_s,
        mat_seams,
        location_gl=(0.0, 0.0, 0.0),
        parent=ball_obj,
        smooth_shading=True,
    )
    return ball_obj, seams_obj


def add_jersey_number_23(bm: bmesh.types.BMesh, z_plane: float, sign_x: float = 1.0) -> None:
    """Model crisp 3D relief digits '23' on jersey chest (+Z) or back (-Z)."""
    r = 0.0075
    # Digit '2' centered at x = -0.042 * sign_x
    x2 = -0.042 * sign_x
    pts_2 = [
        (x2 - 0.024 * sign_x, 0.345, z_plane),
        (x2, 0.362, z_plane + 0.002 * sign_x),
        (x2 + 0.024 * sign_x, 0.345, z_plane),
        (x2 + 0.022 * sign_x, 0.315, z_plane),
        (x2 - 0.024 * sign_x, 0.268, z_plane - 0.003 * sign_x),
        (x2 + 0.026 * sign_x, 0.268, z_plane - 0.003 * sign_x),
    ]
    add_pipe_along_points_gl(bm, pts_2, radius=r, sides=4)

    # Digit '3' centered at x = +0.042 * sign_x
    x3 = 0.042 * sign_x
    pts_3 = [
        (x3 - 0.022 * sign_x, 0.355, z_plane),
        (x3 + 0.022 * sign_x, 0.355, z_plane),
        (x3 + 0.024 * sign_x, 0.320, z_plane),
        (x3 - 0.006 * sign_x, 0.314, z_plane),
        (x3 + 0.025 * sign_x, 0.304, z_plane),
        (x3 + 0.022 * sign_x, 0.268, z_plane - 0.003 * sign_x),
        (x3 - 0.022 * sign_x, 0.268, z_plane - 0.003 * sign_x),
    ]
    add_pipe_along_points_gl(bm, pts_3, radius=r, sides=4)


def build_hand_gl(bm: bmesh.types.BMesh, side_sign: float, wrist_y: float = -0.235) -> None:
    """
    Sculpted basketball dribbling hand oriented palm-DOWN (+Z forward, -Y palm normal when
    forearm bends forward ~75-90 deg!) so when forearm aims forward over the ball, the broad
    palm & spread fingers cup directly over the top hemisphere of the basketball!
    Wait: When forearm hangs straight down (-Y) in rest pose:
      - Rotating forearm FORWARD by -90 deg (`Rx(-pi/2)`) maps local `-Y` -> world `+Z` (forward)
        and local `-Z` -> world `-Y` (DOWN onto top of the ball!!)!
    Let's verify `Rx(-pi/2)`:
      `y' = y*cos(-pi/2) - z*sin(-pi/2) = +z`
      `z' = y*sin(-pi/2) + z*cos(-pi/2) = -y`!!
    Aha! So when forearm bends forward by `-80 deg`, local `+Z` points UP (`+Y` world) and
    local `-Z` points DOWN (`-Y` world, facing the basketball)!!
    Therefore, fingers extending along `-Y` and curving slightly toward `-Z` curl DOWNWARD
    around the basketball when dribbling!!
    """
    palm_y = wrist_y - 0.040
    add_ellipsoid_gl(bm, (0.0, palm_y, 0.0), (0.044, 0.044, 0.020), u_segments=10, v_segments=6)

    # 4 spread fingers extending along -Y and curving toward -Z (into the ball's top curve!)
    finger_specs = [(-0.029, 0.068), (-0.010, 0.078), (0.010, 0.075), (0.028, 0.060)]
    for fx, flen in finger_specs:
        mx = -side_sign * fx
        p0 = (mx * 0.86, palm_y - 0.024, -0.004)
        p1 = (mx * 1.10, palm_y - 0.024 - flen * 0.55, -0.020)
        p2 = (mx * 1.18, palm_y - 0.024 - flen, -0.042)
        add_pipe_along_points_gl(bm, [p0, p1, p2], radius=0.0092, sides=5)

    # Medial thumb spreading wide to control the basketball
    thumb_dir = -side_sign
    t0 = (thumb_dir * 0.032, palm_y + 0.005, -0.004)
    t1 = (thumb_dir * 0.064, palm_y - 0.024, -0.018)
    t2 = (thumb_dir * 0.080, palm_y - 0.050, -0.034)
    add_pipe_along_points_gl(bm, [t0, t1, t2], radius=0.0105, sides=5)


def build_player(
    mat_skin: bpy.types.Material,
    mat_hair: bpy.types.Material,
    mat_kit: bpy.types.Material,
    mat_trim: bpy.types.Material,
    mat_white: bpy.types.Material,
) -> dict[str, bpy.types.Object]:
    player_root = bpy.data.objects.new("Player_Root", None)
    player_root.empty_display_size = 0.25
    player_root.location = gl(0.0, 0.0, 0.14)
    bpy.context.collection.objects.link(player_root)

    # 1. Detailed High-Top Basketball Sneakers: White Outsoles (`Player_Shoes`) + Kit Uppers (`Player_ShoeUppers`)
    bm_soles = bmesh.new()
    bm_uppers = bmesh.new()
    shoe_specs = [
        (-0.21, -0.02, -0.10),  # Right foot (-X)
        (0.21, 0.03, 0.12),     # Left lead foot (+X)
    ]
    for sx, sz, yaw in shoe_specs:
        # Sculpted white rubber basketball outsole/midsole + toe cap
        add_lofted_tube_gl(
            bm_soles,
            [
                ((sx, 0.0, sz + 0.035), 0.062, 0.148),
                ((sx, 0.020, sz + 0.036), 0.064, 0.150),
                ((sx, 0.036, sz + 0.032), 0.058, 0.142),
            ],
            segments=14,
            yaw_rad=yaw,
        )
        # Colored leather high-top upper + ankle collar
        add_lofted_tube_gl(
            bm_uppers,
            [
                ((sx, 0.033, sz + 0.026), 0.056, 0.136),
                ((sx, 0.068, sz + 0.012), 0.052, 0.108),
                ((sx, 0.112, sz - 0.022), 0.047, 0.058),
            ],
            segments=12,
            yaw_rad=yaw,
        )
    shoes_obj = finalize_object("Player_Shoes", bm_soles, mat_white, parent=player_root)
    finalize_object("Player_ShoeUppers", bm_uppers, mat_trim, parent=shoes_obj)

    # 2. Shins (`Player_Shins` in natural skin) + White Athletic Crew Socks (`Player_Socks`)
    bm_shins = bmesh.new()
    bm_socks = bmesh.new()
    for sx, sz in ((-0.21, -0.025), (0.21, 0.02)):
        # Ribbed crew sock from ankle (y=0) to mid-shin (y=0.16)
        add_lofted_tube_gl(
            bm_socks,
            [
                ((sx, -0.01, sz), 0.044, 0.046),
                ((sx, 0.08, sz - 0.004), 0.048, 0.051),
                ((sx, 0.155, sz - 0.008), 0.054, 0.058),
            ],
            segments=12,
        )
        # Sculpted athletic skin calf from sock top (y=0.15) to knee (y=0.42) — NO oversized robot sphere!
        add_lofted_tube_gl(
            bm_shins,
            [
                ((sx, 0.148, sz - 0.008), 0.052, 0.056),
                ((sx, 0.25, sz - 0.014), 0.063, 0.068),  # Gastrocnemius muscle belly
                ((sx, 0.35, sz - 0.006), 0.053, 0.056),
                ((sx, 0.42, sz), 0.054, 0.057),
            ],
            segments=12,
        )
        # Flush interior knee cap (slightly smaller than limb radius so zero bulge!)
        add_ellipsoid_gl(bm_shins, (sx, 0.42, sz), (0.052, 0.050, 0.055), u_segments=10, v_segments=6)

    shins_obj = finalize_object(
        "Player_Shins",
        bm_shins,
        mat_skin,
        location_gl=(0.0, 0.11, 0.01),
        parent=player_root,
    )
    finalize_object("Player_Socks", bm_socks, mat_white, parent=shins_obj)

    # 3. Exposed Lower Quad Skin + Tailored Basketball Shorts (`Player_Thighs`)
    bm_thighs = bmesh.new()
    bm_knees_skin = bmesh.new()
    bm_shorts_trim = bmesh.new()
    for side_s, (sx, sz) in zip((-1.0, 1.0), ((-0.205, -0.015), (0.205, 0.015))):
        add_lofted_tube_gl(
            bm_knees_skin,
            [
                ((sx, -0.025, sz), 0.053, 0.056),
                ((sx, 0.04, sz * 0.9), 0.058, 0.061),
                ((sx, 0.105, sz * 0.8), 0.066, 0.070),
            ],
            segments=12,
        )
        add_lofted_tube_gl(
            bm_thighs,
            [
                ((sx * 0.96, 0.085, sz * 0.8), 0.094, 0.098),
                ((sx * 0.86, 0.24, sz * 0.4), 0.094, 0.098),
                ((sx * 0.58, 0.37, 0.0), 0.086, 0.092),
                ((sx * 0.40, 0.425, 0.0), 0.065, 0.072),
            ],
            segments=12,
        )
        # Side stripe on basketball shorts
        add_pipe_along_points_gl(
            bm_shorts_trim,
            [
                (sx * 0.96 + side_s * 0.094, 0.09, sz * 0.8),
                (sx * 0.86 + side_s * 0.094, 0.24, sz * 0.4),
                (side_s * 0.165, 0.39, 0.0),
            ],
            radius=0.009,
            sides=4,
        )
    add_ellipsoid_gl(bm_thighs, (0.0, 0.385, -0.005), (0.160, 0.102, 0.106), u_segments=14, v_segments=8)

    thighs_obj = finalize_object(
        "Player_Thighs",
        bm_thighs,
        mat_kit,
        location_gl=(0.0, 0.42, 0.0),
        parent=shins_obj,
    )
    finalize_object("Player_KneesSkin", bm_knees_skin, mat_skin, parent=thighs_obj)
    finalize_object("Player_ShortsTrim", bm_shorts_trim, mat_trim, parent=thighs_obj)

    # 4. Sleeveless Basketball Jersey (`Player_Torso`) + Exposed Skin Shoulders (`Player_ShouldersSkin`)
    bm_torso = bmesh.new()
    add_lofted_tube_gl(
        bm_torso,
        [
            ((0.0, -0.06, 0.0), 0.165, 0.112),
            ((0.0, 0.05, 0.004), 0.155, 0.106),
            ((0.0, 0.17, 0.008), 0.162, 0.110),
            ((0.0, 0.30, 0.014), 0.188, 0.122),
            ((0.0, 0.41, 0.014), 0.178, 0.116),  # Narrower sleeveless jersey chest/straps!
            ((0.0, 0.485, 0.008), 0.135, 0.088),  # Shoulder strap bridge
        ],
        segments=16,
    )
    torso_obj = finalize_object(
        "Player_Torso",
        bm_torso,
        mat_kit,
        location_gl=(0.0, 0.43, 0.0),
        parent=thighs_obj,
    )

    # Exposed upper trapezius / clavicles / deltoid bridge in natural skin
    bm_sh_skin = bmesh.new()
    add_lofted_tube_gl(
        bm_sh_skin,
        [
            ((0.0, 0.435, 0.012), 0.216, 0.082),
            ((0.0, 0.475, 0.010), 0.155, 0.078),
            ((0.0, 0.535, 0.008), 0.055, 0.055),
        ],
        segments=14,
    )
    finalize_object("Player_ShouldersSkin", bm_sh_skin, mat_skin, parent=torso_obj)

    # 4b. Jersey Collar Piping, Armhole Trim & Crisp 3D Number '23' (`Player_Trim`)
    bm_trim = bmesh.new()
    vneck_pts = [
        (-0.082, 0.495, 0.072),
        (0.0, 0.405, 0.136),
        (0.082, 0.495, 0.072),
        (0.0, 0.502, -0.085),
    ]
    add_pipe_along_points_gl(bm_trim, vneck_pts, radius=0.010, sides=5, closed=True)
    for side in (-1.0, 1.0):
        armhole = [
            (side * 0.142, 0.492, 0.008),
            (side * 0.178, 0.420, 0.064),
            (side * 0.186, 0.335, 0.010),
            (side * 0.176, 0.420, -0.056),
        ]
        add_pipe_along_points_gl(bm_trim, armhole, radius=0.009, sides=4, closed=True)
        add_pipe_along_points_gl(
            bm_trim,
            [(side * 0.164, -0.04, 0.0), (side * 0.186, 0.32, 0.010)],
            radius=0.009,
            sides=4,
        )
    add_jersey_number_23(bm_trim, z_plane=0.141, sign_x=1.0)
    add_jersey_number_23(bm_trim, z_plane=-0.126, sign_x=-1.0)
    trim_obj = finalize_object("Player_Trim", bm_trim, mat_trim, parent=torso_obj)

    # 5. Realistic-Stylized Sculpted Head (`Player_Head`), Hair (`Player_Hair`) & Sweatband (`Player_Headband`)
    bm_head = bmesh.new()
    # Neck
    add_lofted_tube_gl(
        bm_head,
        [
            ((0.0, -0.02, 0.0), 0.054, 0.054),
            ((0.0, 0.065, 0.008), 0.050, 0.050),
        ],
        segments=10,
    )
    # Facial contour profile (chin, jaw, cheekbones, brow, cranium)
    add_lofted_tube_gl(
        bm_head,
        [
            ((0.0, 0.052, 0.028), 0.046, 0.058),  # Chin
            ((0.0, 0.095, 0.022), 0.074, 0.088),  # Jawline
            ((0.0, 0.140, 0.020), 0.082, 0.096),  # Cheekbones
            ((0.0, 0.175, 0.018), 0.084, 0.100),  # Brow ridge
            ((0.0, 0.220, 0.008), 0.082, 0.096),  # Forehead / cranium
            ((0.0, 0.258, 0.002), 0.050, 0.060),
        ],
        segments=14,
    )
    # Sculpted nose bridge & tip on front face (+Z)
    add_pipe_along_points_gl(
        bm_head,
        [(0.0, 0.168, 0.112), (0.0, 0.132, 0.126), (0.0, 0.122, 0.114)],
        radius=0.013,
        sides=5,
    )
    # Sculpted ears on +-X
    for side in (-1.0, 1.0):
        add_ellipsoid_gl(bm_head, (side * 0.084, 0.145, 0.005), (0.012, 0.024, 0.016), u_segments=8, v_segments=5)

    head_obj = finalize_object(
        "Player_Head",
        bm_head,
        mat_skin,
        location_gl=(0.0, 0.53, 0.01),
        parent=torso_obj,
    )

    # Short Textured Taper-Fade Haircut + Subtle Eyes/Brows
    bm_hair = bmesh.new()
    add_lofted_tube_gl(
        bm_hair,
        [
            ((0.0, 0.206, 0.002), 0.085, 0.099),
            ((0.0, 0.236, 0.004), 0.087, 0.102),
            ((0.0, 0.268, 0.004), 0.072, 0.086),
            ((0.0, 0.284, 0.002), 0.036, 0.044),
        ],
        segments=14,
    )
    for side in (-1.0, 1.0):
        # Clean stylized athletic eyebrows & eyes below the forehead headband
        add_pipe_along_points_gl(
            bm_hair,
            [(side * 0.016, 0.175, 0.114), (side * 0.044, 0.173, 0.104)],
            radius=0.0045,
            sides=4,
        )
        add_ellipsoid_gl(bm_hair, (side * 0.029, 0.162, 0.108), (0.007, 0.005, 0.005), u_segments=6, v_segments=4)
    finalize_object("Player_Hair", bm_hair, mat_hair, parent=head_obj)

    # Athletic Cloth Headband sitting naturally on forehead above eyebrows (y = 0.200)
    bm_hb = bmesh.new()
    hb_pts = [
        (math.cos(i / 22 * math.tau) * 0.086, 0.200, 0.010 + math.sin(i / 22 * math.tau) * 0.101)
        for i in range(22)
    ]
    add_pipe_along_points_gl(bm_hb, hb_pts, radius=0.012, sides=6, closed=True)
    headband_obj = finalize_object("Player_Headband", bm_hb, mat_white, parent=head_obj)

    # 6. Anatomical Skin Arms (NO oversized robot joint balls!) + Sweatbands + Hands
    arms = {}
    for label, side_sign in (("R", -1.0), ("L", 1.0)):
        bm_ua = bmesh.new()
        # Flush interior shoulder cap matching deltoid radius
        add_ellipsoid_gl(bm_ua, (0.0, 0.0, 0.0), (0.058, 0.062, 0.058), u_segments=10, v_segments=6)
        add_lofted_tube_gl(
            bm_ua,
            [
                ((0.0, 0.01, 0.0), 0.058, 0.060),
                ((side_sign * 0.006, -0.07, 0.003), 0.056, 0.058),  # Deltoid taper
                ((side_sign * 0.008, -0.15, 0.005), 0.051, 0.054),  # Bicep / tricep
                ((side_sign * 0.004, -0.23, 0.002), 0.044, 0.046),
                ((0.0, -0.29, 0.0), 0.042, 0.043),
            ],
            segments=12,
        )
        # Flush interior elbow cap
        add_ellipsoid_gl(bm_ua, (0.0, -0.29, 0.0), (0.041, 0.041, 0.042), u_segments=10, v_segments=6)
        ua_obj = finalize_object(
            f"Player_UpperArm_{label}",
            bm_ua,
            mat_skin,
            location_gl=(side_sign * 0.212, 0.445, 0.012),
            parent=torso_obj,
        )

        bm_fa = bmesh.new()
        add_lofted_tube_gl(
            bm_fa,
            [
                ((0.0, 0.0, 0.0), 0.042, 0.043),
                ((0.0, -0.07, 0.003), 0.045, 0.046),  # Forearm flexors/extensors
                ((0.0, -0.17, 0.002), 0.035, 0.036),
                ((0.0, -0.235, 0.0), 0.031, 0.030),   # Wrist
            ],
            segments=10,
        )
        build_hand_gl(bm_fa, side_sign=side_sign, wrist_y=-0.235)
        fa_obj = finalize_object(
            f"Player_Forearm_{label}",
            bm_fa,
            mat_skin,
            location_gl=(0.0, -0.29, 0.0),
            parent=ua_obj,
        )

        # Cloth Wristband on forearm
        bm_wb = bmesh.new()
        add_lofted_tube_gl(
            bm_wb,
            [
                ((0.0, -0.185, 0.001), 0.038, 0.039),
                ((0.0, -0.222, 0.001), 0.035, 0.036),
            ],
            segments=10,
        )
        finalize_object(f"Player_Wristband_{label}", bm_wb, mat_trim, parent=fa_obj)

        arms[f"upper_{label}"] = ua_obj
        arms[f"fore_{label}"] = fa_obj

    return {
        "root": player_root,
        "shoes": shoes_obj,
        "shins": shins_obj,
        "thighs": thighs_obj,
        "torso": torso_obj,
        "trim": trim_obj,
        "head": head_obj,
        "headband": headband_obj,
        **arms,
    }


def build_arena_bleachers_and_crowd(
    mat_bleacher: bpy.types.Material,
    mat_bleacher_light: bpy.types.Material,
    mat_skin: bpy.types.Material,
    mat_hair: bpy.types.Material,
    mat_jerseys: list[bpy.types.Material],
) -> None:
    """
    Build 4-tier wrap-around arena bleachers behind the baseline + 28 musical spectators
    grouped into 4 tier rows (`Crowd_Row_0..3`), each with articulated cheering arms
    (`Crowd_Arms_0..3`) pivoted at that tier's exact shoulder height.
    """
    bm_bl = bmesh.new()
    bm_lights = bmesh.new()

    # 1. Center grandstand behind hoop + Left & Right angled stadium wings (facing inward toward court!)
    wing_sections = [
        (0.0, -5.40, 10.6, 0.0),      # Main rear grandstand (x in [-5.3, +5.3])
        (-6.95, -3.35, 4.5, 0.62),    # Left wing facing inward (+X, +Z)
        (6.95, -3.35, 4.5, -0.62),    # Right wing facing inward (-X, +Z)
    ]

    for cx, cz_front, width, yaw in wing_sections:
        cos_y = math.cos(yaw)
        sin_y = math.sin(yaw)

        def place_section_box(local_z: float, cy: float, w: float, h: float, d: float, target_bm=bm_bl):
            # Transform local offset (0, cy, local_z) by yaw around (cx, cz_front)
            wx = cx + local_z * sin_y
            wz = cz_front + local_z * cos_y
            add_box_gl(target_bm, (wx, cy, wz), (w, h, d), yaw_rad=yaw)

        # Front court-side barrier wall + glowing LED strip along top rail
        place_section_box(0.0, 0.27, width, 0.54, 0.14)
        place_section_box(0.08, 0.50, width * 0.96, 0.035, 0.03, target_bm=bm_lights)

        # 4 stepped concrete/wood bleacher seating tiers
        for tier in range(4):
            y_top = 0.52 + tier * 0.56
            z_off = -0.38 - tier * 0.72
            place_section_box(z_off, y_top * 0.5, width, y_top, 0.74)
            # Warm step-riser accent strip along each tier front edge
            place_section_box(z_off + 0.375, y_top - 0.03, width * 0.92, 0.025, 0.02, target_bm=bm_lights)

        # Rear arena parapet wall framing the upper silhouette
        place_section_box(-3.12, 1.58, width, 3.16, 0.22)
        place_section_box(-3.00, 3.12, width * 0.98, 0.04, 0.03, target_bm=bm_lights)

    bleachers_obj = finalize_object("Arena_Bleachers", bm_bl, mat_bleacher, smooth_shading=False)
    finalize_object("Arena_BleacherLights", bm_lights, mat_bleacher_light, parent=bleachers_obj, smooth_shading=False)

    # 2. Spectators across the 4 tiers (`Crowd_Root` -> `Crowd_Row_0..3`)
    crowd_root = bpy.data.objects.new("Crowd_Root", None)
    crowd_root.empty_display_size = 0.3
    bpy.context.collection.objects.link(crowd_root)

    # Seat (X, optional_Z) coordinates per tier across center stand & inward-facing side wings
    tier_seat_layouts = [
        [(-6.85, -3.85), (-4.45, None), (-3.25, None), (-2.05, None), (-1.10, None), (1.10, None), (2.20, None), (3.40, None), (4.55, None), (6.85, -3.85)],
        [(-7.35, -4.25), (-4.70, None), (-3.50, None), (-2.30, None), (1.35, None), (2.55, None), (3.75, None), (7.35, -4.25)],
        [(-4.55, None), (-3.30, None), (-2.05, None), (1.20, None), (2.40, None), (3.60, None), (4.70, None)],
        [(-4.20, None), (-2.85, None), (-1.65, None), (1.65, None), (2.90, None), (4.20, None)],
    ]

    global_fan_idx = 0
    for tier, seat_list in enumerate(tier_seat_layouts):
        y_seat = 0.52 + tier * 0.56
        z_tier = -5.76 - tier * 0.72
        y_shoulder = y_seat + 0.60

        row_root = bpy.data.objects.new(f"Crowd_Row_{tier}", None)
        row_root.empty_display_size = 0.2
        row_root.parent = crowd_root
        bpy.context.collection.objects.link(row_root)

        bm_jersey_a = bmesh.new()
        bm_jersey_b = bmesh.new()
        bm_skin = bmesh.new()
        bm_hair = bmesh.new()
        bm_arms = bmesh.new()

        for idx, (fx, z_override) in enumerate(seat_list):
            phase_u = (global_fan_idx * 0.381966011) % 1.0
            global_fan_idx += 1

            h_scale = 0.94 + ((idx * 37 + tier * 17) % 5) * 0.03
            fz = z_override if z_override is not None else (z_tier + (((idx + tier) % 3) - 1) * 0.05)
            yaw = math.atan2(-fx, 0.5 - fz) * 0.72

            target_jersey = bm_jersey_a if (idx + tier) % 2 == 0 else bm_jersey_b

            # Seated lower lap & legs block (v=0.25 so bench contact stays grounded while torso rises)
            f0 = len(bm_hair.faces)
            add_box_gl(bm_hair, (fx, y_seat - 0.05, fz + 0.16), (0.26 * h_scale, 0.24, 0.26), yaw_rad=yaw)
            tag_new_faces_uv(bm_hair, f0, phase_u, v_fn=lambda _x, ty, _z, ys=y_seat: max(0.0, min(0.35, (ty - (ys - 0.17)) / 0.35)))

            # Torso / streetball hoodie or jersey rising from bench
            f0 = len(target_jersey.faces)
            add_lofted_tube_gl(
                target_jersey,
                [
                    ((fx, y_seat + 0.04, fz), 0.155 * h_scale, 0.105),
                    ((fx, y_seat + 0.32, fz + 0.01), 0.185 * h_scale, 0.118),
                    ((fx, y_shoulder + 0.03, fz + 0.015), 0.175 * h_scale, 0.105),
                ],
                segments=6,
                yaw_rad=yaw,
            )
            tag_new_faces_uv(target_jersey, f0, phase_u, v_fn=lambda _x, ty, _z, ys=y_seat: max(0.15, min(1.0, (ty - ys) / 0.62)))

            # Warm skin head + hair/cap dome seated cleanly on shoulders
            head_y = y_shoulder + 0.115 * h_scale
            f0 = len(bm_skin.faces)
            add_ellipsoid_gl(bm_skin, (fx, head_y, fz + 0.025), (0.082, 0.102, 0.088), u_segments=6, v_segments=4)
            tag_new_faces_uv(bm_skin, f0, phase_u, v_fn=lambda _x, _y, _z: 1.0)

            f0 = len(bm_hair.faces)
            add_ellipsoid_gl(bm_hair, (fx, head_y + 0.048, fz + 0.015), (0.086, 0.068, 0.092), u_segments=6, v_segments=3)
            tag_new_faces_uv(bm_hair, f0, phase_u, v_fn=lambda _x, _y, _z: 1.0)

            # Articulated cheering arms expressed relative to `Crowd_Arms_{tier}` pivot (0, y_shoulder, z_tier)
            rel_z = fz - z_tier
            f0 = len(bm_arms.faces)
            for side in (-1.0, 1.0):
                sx = fx + side * 0.185 * h_scale
                p_sh = (sx, 0.0, rel_z + 0.015)
                p_el = (sx + side * 0.05, 0.11, rel_z + 0.15)
                p_hand = (sx + side * 0.07, 0.28, rel_z + 0.22)
                add_pipe_along_points_gl(bm_arms, [p_sh, p_el, p_hand], radius=0.036, sides=4)
            tag_new_faces_uv(bm_arms, f0, phase_u, v_fn=lambda _x, ty, _z: max(0.0, min(1.0, ty / 0.30)))

        mat_a = mat_jerseys[tier % len(mat_jerseys)]
        mat_b = mat_jerseys[(tier + 1) % len(mat_jerseys)]
        finalize_object(f"Crowd_JerseysA_{tier}", bm_jersey_a, mat_a, parent=row_root, uv_mode="preserve")
        finalize_object(f"Crowd_JerseysB_{tier}", bm_jersey_b, mat_b, parent=row_root, uv_mode="preserve")
        finalize_object(f"Crowd_Skin_{tier}", bm_skin, mat_skin, parent=row_root, uv_mode="preserve")
        finalize_object(f"Crowd_PantsHair_{tier}", bm_hair, mat_hair, parent=row_root, uv_mode="preserve")
        finalize_object(
            f"Crowd_Arms_{tier}",
            bm_arms,
            mat_skin,
            location_gl=(0.0, y_shoulder, z_tier),
            parent=row_root,
            uv_mode="preserve",
        )


def generate_court_pulse() -> dict:
    clear_scene()

    mat_floor = make_material(
        "Mat_Court_Floor",
        base_color=(0.62, 0.40, 0.21, 1.0),
        roughness=0.36,
        metallic=0.02,
    )
    mat_lines = make_material(
        "Mat_Court_Lines",
        base_color=(0.95, 0.96, 0.98, 1.0),
        roughness=0.32,
        metallic=0.02,
        emission_color=(0.85, 0.92, 1.0, 1.0),
        emission_strength=0.35,
    )
    mat_hoop_struct = make_material(
        "Mat_Hoop_Structure",
        base_color=(0.12, 0.15, 0.21, 1.0),
        roughness=0.38,
        metallic=0.60,
    )
    mat_hoop_glass = make_material(
        "Mat_Hoop_Glass",
        base_color=(0.78, 0.88, 0.96, 0.28),
        roughness=0.08,
        metallic=0.10,
        alpha=0.28,
    )
    mat_board_lines = make_material(
        "Mat_Hoop_BoardLines",
        base_color=(0.96, 0.97, 0.99, 1.0),
        roughness=0.25,
        metallic=0.05,
        emission_color=(1.0, 0.92, 0.82, 1.0),
        emission_strength=0.6,
    )
    mat_hoop_rim = make_material(
        "Mat_Hoop_RimNet",
        base_color=(0.92, 0.29, 0.08, 1.0),
        roughness=0.30,
        metallic=0.42,
        emission_color=(0.95, 0.32, 0.06, 1.0),
        emission_strength=0.45,
    )
    mat_hoop_net = make_material(
        "Mat_Hoop_Net",
        base_color=(0.94, 0.95, 0.97, 1.0),
        roughness=0.68,
        metallic=0.0,
    )
    mat_skin = make_material(
        "Mat_Player_Skin",
        base_color=(0.62, 0.36, 0.22, 1.0),
        roughness=0.56,
        metallic=0.02,
    )
    mat_hair = make_material(
        "Mat_Player_Hair",
        base_color=(0.06, 0.05, 0.05, 1.0),
        roughness=0.78,
        metallic=0.02,
    )
    mat_kit = make_material(
        "Mat_Player_Kit",
        base_color=(0.08, 0.16, 0.34, 1.0),
        roughness=0.58,
        metallic=0.04,
    )
    mat_trim = make_material(
        "Mat_Player_Trim",
        base_color=(0.86, 0.18, 0.16, 1.0),
        roughness=0.36,
        metallic=0.08,
        emission_color=(0.90, 0.22, 0.14, 1.0),
        emission_strength=0.35,
    )
    mat_white = make_material(
        "Mat_Player_White",
        base_color=(0.93, 0.94, 0.96, 1.0),
        roughness=0.46,
        metallic=0.02,
    )
    mat_ball = make_material(
        "Mat_Ball_Leather",
        base_color=(0.82, 0.31, 0.08, 1.0),
        roughness=0.58,
        metallic=0.02,
    )
    mat_seams = make_material(
        "Mat_Ball_Seams",
        base_color=(0.07, 0.06, 0.06, 1.0),
        roughness=0.45,
        metallic=0.04,
    )
    mat_bleacher = make_material(
        "Mat_Arena_Bleachers",
        base_color=(0.09, 0.12, 0.19, 1.0),
        roughness=0.68,
        metallic=0.18,
    )
    mat_bleacher_light = make_material(
        "Mat_Arena_BleacherLights",
        base_color=(1.0, 0.76, 0.36, 1.0),
        roughness=0.25,
        metallic=0.05,
        emission_color=(1.0, 0.65, 0.22, 1.0),
        emission_strength=1.1,
    )
    mat_crowd_gold = make_material(
        "Mat_Crowd_Gold",
        base_color=(0.88, 0.64, 0.14, 1.0),
        roughness=0.62,
        metallic=0.03,
    )

    build_court_floor(mat_floor)
    build_court_lines(mat_lines)
    build_hoop(mat_hoop_struct, mat_hoop_glass, mat_board_lines, mat_hoop_rim, mat_hoop_net)
    build_basketball(mat_ball, mat_seams)
    player_parts = build_player(mat_skin, mat_hair, mat_kit, mat_trim, mat_white)
    build_arena_bleachers_and_crowd(
        mat_bleacher,
        mat_bleacher_light,
        mat_skin,
        mat_hair,
        [mat_trim, mat_crowd_gold, mat_kit, mat_white],
    )

    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg_node = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg_node:
        bg_node.inputs[0].default_value = (0.02, 0.03, 0.06, 1.0)
        bg_node.inputs[1].default_value = 0.9

    mesh_objects = [o for o in bpy.data.objects if o.type == "MESH"]
    tri_counts = {obj.name: len(obj.data.polygons) for obj in mesh_objects}
    total_tris = sum(tri_counts.values())
    if total_tris > MAX_TRIANGLE_BUDGET:
        raise RuntimeError(f"Triangle budget exceeded: {total_tris} > {MAX_TRIANGLE_BUDGET}")

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    if "--save-blend" in sys.argv:
        os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=False,
    )

    report = {
        "blender_version": bpy.app.version_string,
        "triangles_by_object": tri_counts,
        "total_triangles": total_tris,
        "budget_max": MAX_TRIANGLE_BUDGET,
        "player_nodes": [p.name for p in player_parts.values()],
        "blend_path": BLEND_PATH,
        "glb_path": GLB_PATH,
        "glb_bytes": os.path.getsize(GLB_PATH),
    }
    print("COURT_PULSE_REPORT_JSON:" + json.dumps(report))
    return report


if __name__ == "__main__":
    generate_court_pulse()
