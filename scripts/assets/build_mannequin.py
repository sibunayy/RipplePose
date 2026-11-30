"""Build the RipplePose mannequin from MakeHuman/MPFB CC0 assets.

Run with the PyPI `bpy` module (Blender as a Python module), never from inside the
download directory. See scripts/assets/README.md for the exact reproduction steps.

    BLENDER_USER_RESOURCES=<scratch>/blender-user \
      <venv>/bin/python -I scripts/assets/build_mannequin.py <mpfb-2.0.18.zip> <out.glb> <out.rig.json>

Produces an *uncompressed* GLB (meshopt compression is a separate gltf-transform step)
plus the rig contract JSON.

What it does:
  1. Installs + enables the MPFB extension into an isolated Blender user-resources dir.
  2. Plans the topology once, on the neutral human: keep the `body` vertex group (drop all
     helper geometry), and also drop the eye-socket cavity faces (body faces near a helper
     eyeball that face towards its centre). That leaves one 36-vertex rim loop per eye,
     which is closed with a domed cap (concentric rings + centre vertex) that reads as a
     closed eyelid.
  3. For the neutral macro state and each of the 8 morph states, creates a fresh MPFB
     human (feet on ground) with the `game_engine` rig fitted to that shape, and records
     the kept vertex positions, the eye-cap positions (same construction from that state's
     rim and eyeball) and the bone head positions. Vertex order is identical in every state.
  4. On the neutral human: bakes the macro shape, applies the topology plan, gives the cap
     vertices the averaged skin weights of their rim loop, keeps only bone vertex groups,
     adds 8 shape keys (positions of each morph state, i.e. deltas from neutral), shades
     smooth, assigns one plain material, and exports a skinned glTF (Y-up).
  5. Writes jointOffsets: per morph, the bone-head delta (glTF bind space, metres,
     Y-up) for every mapped HumanBone whose delta is >= 1e-5 m.
"""

import json
import math
import sys
from collections import Counter

import bpy  # must be imported before the other Blender modules
import addon_utils
import bmesh
from mathutils import Vector

ADDON = "bl_ext.user_default.mpfb"
RIG = "game_engine"

NEUTRAL = {
    "gender": 0.5, "age": 0.5, "muscle": 0.5, "weight": 0.5,
    "proportions": 0.5, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
    "race": {"asian": 1.0 / 3.0, "caucasian": 1.0 / 3.0, "african": 1.0 / 3.0},
}

# Morph name -> macro overrides relative to NEUTRAL (values verbatim from the task brief).
MORPHS = [
    ("female", {"gender": 0.0}),
    ("male", {"gender": 1.0}),
    ("child", {"age": 0.1313}),
    ("elderly", {"age": 1.0}),
    ("weightMin", {"weight": 0.0}),
    ("weightMax", {"weight": 1.0}),
    ("muscleMin", {"muscle": 0.0}),
    ("muscleMax", {"muscle": 1.0}),
]

# VRM 1.0 HumanBone -> MPFB game_engine bone (== glTF node name after export).
CENTER = {
    "hips": "pelvis", "spine": "spine_01", "chest": "spine_02", "upperChest": "spine_03",
    "neck": "neck_01", "head": "head",
}
SIDED = {
    "Shoulder": "clavicle", "UpperArm": "upperarm", "LowerArm": "lowerarm", "Hand": "hand",
    "UpperLeg": "thigh", "LowerLeg": "calf", "Foot": "foot", "Toes": "ball",
    "ThumbMetacarpal": "thumb_01", "ThumbProximal": "thumb_02", "ThumbDistal": "thumb_03",
    "IndexProximal": "index_01", "IndexIntermediate": "index_02", "IndexDistal": "index_03",
    "MiddleProximal": "middle_01", "MiddleIntermediate": "middle_02", "MiddleDistal": "middle_03",
    "RingProximal": "ring_01", "RingIntermediate": "ring_02", "RingDistal": "ring_03",
    "LittleProximal": "pinky_01", "LittleIntermediate": "pinky_02", "LittleDistal": "pinky_03",
}
BONES = dict(CENTER)
for vrm, ge in SIDED.items():
    BONES["left" + vrm] = ge + "_l"
    BONES["right" + vrm] = ge + "_r"

OFFSET_EPS = 1e-5

# Eye cap: socket faces within EYE_CAVITY_RADIUS x eyeball radius of the helper eyeball
# centre whose normal points at that centre are removed (stable for 1.2..1.6). The rim
# loop is then closed with CAP_RINGS concentric rings that rise to CAP_DOME x the rim's
# mean radius above the rim plane (parabolic profile), so the lid reads as gently convex.
EYE_CAVITY_RADIUS = 1.4
CAP_RINGS = 4
CAP_DOME = 0.22
EYES = ("helper-l-eye", "helper-r-eye")


def to_gltf(v):
    """Blender Z-up -> glTF Y-up (what the glTF exporter does with export_yup)."""
    return (v[0], v[2], -v[1])


def enable_mpfb(zip_path):
    bpy.ops.extensions.package_install_files(filepath=zip_path, repo="user_default", enable_on_install=True)
    addon_utils.enable(ADDON, default_set=True)


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def macro(overrides):
    d = json.loads(json.dumps(NEUTRAL))
    d.update(overrides)
    return d


def make_human(macro_dict, with_weights):
    from bl_ext.user_default.mpfb.services.humanservice import HumanService

    basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=macro_dict)
    armature = HumanService.add_builtin_rig(basemesh, RIG, import_weights=with_weights)
    if armature is None:
        raise RuntimeError("add_builtin_rig returned None")
    return basemesh, armature


def group_indices(basemesh, name):
    gi = basemesh.vertex_groups[name].index
    return [v.index for v in basemesh.data.vertices if any(g.group == gi and g.weight > 0 for g in v.groups)]


def shaped_coords(basemesh):
    """All vertex positions with the macro shape keys mixed in (world space, Z-up)."""
    keys = basemesh.data.shape_keys
    mw = basemesh.matrix_world
    if keys is None:
        return [mw @ v.co for v in basemesh.data.vertices]
    basis = keys.reference_key
    coords = [v.co.copy() for v in basis.data]
    for kb in keys.key_blocks:
        if kb == basis or kb.mute or kb.value == 0.0:
            continue
        w = kb.value
        for i, (p, b) in enumerate(zip(kb.data, basis.data)):
            coords[i] += (p.co - b.co) * w
    return [mw @ c for c in coords]


def bone_heads(armature):
    mw = armature.matrix_world
    return {b.name: tuple(mw @ b.head_local) for b in armature.data.bones}


def newell(points):
    n = Vector((0.0, 0.0, 0.0))
    for a, b in zip(points, points[1:] + points[:1]):
        n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
    return n


def eyeballs(basemesh, coords):
    """(centre, radius) of each helper eyeball, in EYES order."""
    out = []
    for name in EYES:
        ids = group_indices(basemesh, name)
        c = sum((coords[i] for i in ids), Vector()) / len(ids)
        out.append((c, sum((coords[i] - c).length for i in ids) / len(ids)))
    return out


def plan_topology(basemesh, coords):
    """Decide, once, which original vertices/faces survive and where the eye rims are.

    Returns (keep, kept_faces, rims): `keep` is the sorted list of original vertex
    indices that survive, `kept_faces` the original polygon vertex tuples that survive, and
    `rims[e]` the ordered rim loop (original indices) of eye e.
    """
    body = set(group_indices(basemesh, "body"))
    eyes = eyeballs(basemesh, coords)
    kept_faces = []
    cavity = 0
    for poly in basemesh.data.polygons:
        vs = list(poly.vertices)
        if not all(v in body for v in vs):
            continue
        pts = [coords[v] for v in vs]
        cen = sum(pts, Vector()) / len(pts)
        n = newell(pts)
        if any((cen - c).length < EYE_CAVITY_RADIUS * r and n.dot(cen - c) < 0 for c, r in eyes):
            cavity += 1
            continue
        kept_faces.append(tuple(vs))
    keep = sorted({v for f in kept_faces for v in f})

    edges = Counter()
    for f in kept_faces:
        for a, b in zip(f, f[1:] + f[:1]):
            edges[(min(a, b), max(a, b))] += 1
    adj = {}
    for (a, b), count in edges.items():
        if count == 1:
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    if any(len(adj[v]) != 2 for v in adj):
        raise RuntimeError("eye rim is not a simple loop")
    loops = []
    seen = set()
    for start in sorted(adj):
        if start in seen:
            continue
        loop = [start]
        seen.add(start)
        prev, cur = None, start
        while True:
            nxt = min(v for v in adj[cur] if v != prev)
            if nxt == start:
                break
            loop.append(nxt)
            seen.add(nxt)
            prev, cur = cur, nxt
        loops.append(loop)
    if len(loops) != 2:
        raise RuntimeError(f"expected 2 open eye rims after removing the sockets, found {len(loops)}")
    rims = []
    for c, _r in eyes:
        rims.append(min(loops, key=lambda lp: (sum((coords[v] for v in lp), Vector()) / len(lp) - c).length))
    if rims[0] is rims[1]:
        raise RuntimeError("both eyes matched the same rim loop")
    print(f"topology: {len(body)} body verts -> {len(keep)} kept, {cavity} socket faces removed, "
          f"rim loops {[len(r) for r in rims]}")
    return keep, kept_faces, rims


def cap_points(rim_pts, eye_centre):
    """Cap vertices for one rim: CAP_RINGS-1 inner rings (rim order), then the centre."""
    c0 = sum(rim_pts, Vector()) / len(rim_pts)
    n = newell(rim_pts).normalized()
    if n.dot(c0 - eye_centre) < 0:
        n = -n  # point out of the head
    h = CAP_DOME * sum((p - c0).length for p in rim_pts) / len(rim_pts)
    pts = []
    for k in range(1, CAP_RINGS):
        s = k / CAP_RINGS
        lift = h * (2 * s - s * s)
        pts.extend(p.lerp(c0, s) + n * lift for p in rim_pts)
    pts.append(c0 + n * h)
    return pts, n


def cap_faces(rim_new, first):
    """Cap faces for one rim (indices in the final mesh); rings start at index `first`."""
    m = len(rim_new)
    rings = [rim_new] + [[first + (k - 1) * m + i for i in range(m)] for k in range(1, CAP_RINGS)]
    centre = first + (CAP_RINGS - 1) * m
    faces = []
    for k in range(CAP_RINGS - 1):
        a, b = rings[k], rings[k + 1]
        faces.extend((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]) for i in range(m))
    last = rings[-1]
    faces.extend((last[i], last[(i + 1) % m], centre) for i in range(m))
    return faces


def state_positions(basemesh, coords, keep, rims):
    """Final-mesh vertex positions for one state: kept vertices, then each eye's cap."""
    out = [coords[i] for i in keep]
    for (c, _r), rim in zip(eyeballs(basemesh, coords), rims):
        pts, _n = cap_points([coords[v] for v in rim], c)
        out.extend(pts)
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    zip_path, out_glb, out_rig = argv[:3]

    enable_mpfb(zip_path)

    # --- plan the topology on the neutral human
    clear_scene()
    probe, _ = make_human(macro(NEUTRAL), with_weights=False)
    keep, kept_faces, rims = plan_topology(probe, shaped_coords(probe))

    # --- morph states, each in a fresh scene, with identical vertex order
    states = {}
    for name, overrides in MORPHS:
        clear_scene()
        bm_, arm_ = make_human(macro(overrides), with_weights=False)
        states[name] = (state_positions(bm_, shaped_coords(bm_), keep, rims), bone_heads(arm_))

    # --- neutral human, the one we export
    clear_scene()
    basemesh, armature = make_human(macro(NEUTRAL), with_weights=True)
    neutral_all = shaped_coords(basemesh)
    neutral = state_positions(basemesh, neutral_all, keep, rims)
    neutral_heads = bone_heads(armature)
    eye_info = eyeballs(basemesh, neutral_all)

    for name, bone in BONES.items():
        if bone not in armature.data.bones:
            raise RuntimeError(f"rig {RIG} has no bone {bone} for {name}")

    mesh = basemesh.data
    # Bake the mixed macro shape into the base mesh and drop MPFB's shape keys.
    if mesh.shape_keys is not None:
        basemesh.shape_key_clear()
    inv = basemesh.matrix_world.inverted()
    for v, c in zip(mesh.vertices, neutral_all):
        v.co = inv @ c

    # Rim weights, read before the vertex groups are reindexed by the deletion.
    bone_names = {b.name for b in armature.data.bones}
    rim_weights = []
    for rim in rims:
        acc = Counter()
        for vi in rim:
            for g in mesh.vertices[vi].groups:
                name = basemesh.vertex_groups[g.group].name
                if name in bone_names:
                    acc[name] += g.weight
        total = sum(acc.values())
        rim_weights.append({k: w / total for k, w in acc.items()})

    # Apply the topology plan: drop helpers + socket vertices, then any socket face left.
    new_index = {old: new for new, old in enumerate(keep)}
    keep_set = set(keep)
    kept_face_keys = {tuple(sorted(new_index[v] for v in f)) for f in kept_faces}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep_set], context="VERTS")
    bm.verts.index_update()
    stray = [f for f in bm.faces if tuple(sorted(v.index for v in f.verts)) not in kept_face_keys]
    bmesh.ops.delete(bm, geom=stray, context="FACES")  # also drops their now-loose edges
    if len(bm.verts) != len(keep) or len(bm.faces) != len(kept_faces):
        raise RuntimeError(f"plan mismatch: {len(bm.verts)} verts/{len(bm.faces)} faces, "
                           f"expected {len(keep)}/{len(kept_faces)}")
    # Round-trip through the mesh so the BMesh has no freed slots: new vertices must append
    # at the end (BMesh reuses deleted slots, which would scramble the vertex order).
    bm.to_mesh(mesh)
    bm.free()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    verts = list(bm.verts)

    # Eye caps: append the cap vertices and faces, wound to face out of the head.
    mw = basemesh.matrix_world
    cap_vertex_ranges = []
    for (c, _r), rim in zip(eye_info, rims):
        pts, n = cap_points([neutral_all[v] for v in rim], c)
        first = len(verts)
        verts.extend(bm.verts.new(inv @ p) for p in pts)
        faces = cap_faces([new_index[v] for v in rim], first)
        if newell([neutral[i] for i in faces[-1]]).dot(n) < 0:
            faces = [tuple(reversed(f)) for f in faces]
        for f in faces:
            bm.faces.new([verts[i] for i in f])
        cap_vertex_ranges.append(range(first, first + len(pts)))
    bm.normal_update()
    open_edges = sum(1 for e in bm.edges if not e.is_manifold)
    flipped = sum(1 for e in bm.edges if e.is_manifold and not e.is_contiguous)
    if open_edges or flipped:
        raise RuntimeError(f"mesh not closed/consistent: {open_edges} non-manifold, {flipped} flipped edges")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    if len(mesh.vertices) != len(neutral):
        raise RuntimeError(f"expected {len(neutral)} vertices, got {len(mesh.vertices)}")
    worst = max(max(abs(a - b) for a, b in zip(mw @ v.co, n)) for v, n in zip(mesh.vertices, neutral))
    if worst > 1e-5:
        raise RuntimeError(f"vertex order differs from the plan (max err {worst})")

    # Only bone vertex groups survive (the exporter skins by group name); caps follow the rim.
    for vg in list(basemesh.vertex_groups):
        if vg.name not in bone_names:
            basemesh.vertex_groups.remove(vg)
    for weights, verts in zip(rim_weights, cap_vertex_ranges):
        for name, w in weights.items():
            basemesh.vertex_groups[name].add(list(verts), w, "REPLACE")

    for mod in list(basemesh.modifiers):
        if mod.type != "ARMATURE":
            basemesh.modifiers.remove(mod)

    # Morph targets as shape keys (absolute positions of each state; exported as deltas).
    basemesh.shape_key_add(name="Basis", from_mix=False)
    morph_max = {}
    for name, _ in MORPHS:
        coords, _heads = states[name]
        kb = basemesh.shape_key_add(name=name, from_mix=False)
        best = 0.0
        for i, c in enumerate(coords):
            local = inv @ c
            kb.data[i].co = local
            best = max(best, (local - mesh.vertices[i].co).length)
        kb.value = 0.0
        morph_max[name] = best

    for p in mesh.polygons:
        p.use_smooth = True

    mesh.materials.clear()
    mat = bpy.data.materials.new("mannequin_clay")
    mat.diffuse_color = (0.8, 0.78, 0.75, 1.0)
    mat.roughness = 0.9
    mat.use_backface_culling = True  # exported as doubleSided: false
    mesh.materials.append(mat)

    basemesh.name = mesh.name = "mannequin"
    armature.name = "mannequin_rig"

    # --- joint offsets in glTF bind space
    offsets = {}
    for name, _ in MORPHS:
        _coords, heads = states[name]
        per = {}
        for hb, bone in BONES.items():
            a, b = to_gltf(heads[bone]), to_gltf(neutral_heads[bone])
            d = [a[k] - b[k] for k in range(3)]
            if math.sqrt(sum(x * x for x in d)) >= OFFSET_EPS:
                per[hb] = [round(x, 6) for x in d]
        offsets[name] = per

    # --- export
    bpy.ops.object.select_all(action="DESELECT")
    basemesh.select_set(True)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_try_sparse_sk=False,
        export_animations=False,
        export_texcoords=False,
        export_tangents=False,
        export_normals=True,
        export_materials="EXPORT",
        export_extras=False,
        export_def_bones=False,
        export_all_influences=False,
    )

    rig = {
        "version": 1,
        "bones": BONES,
        "morphs": [name for name, _ in MORPHS],
        "jointOffsets": offsets,
    }
    with open(out_rig, "w") as fh:
        json.dump(rig, fh, indent=2)
        fh.write("\n")

    neutral_z = [c.z for c in neutral]
    print("neutral height (m):", max(neutral_z) - min(neutral_z))
    print("vertices:", len(mesh.vertices), "triangles:", sum(len(p.vertices) - 2 for p in mesh.polygons))
    for name, v in morph_max.items():
        print(f"morph {name}: max vertex delta {v:.4f} m, joint offsets {len(offsets[name])}")
    print("neutral bone heads (glTF):", json.dumps({hb: [round(x, 5) for x in to_gltf(neutral_heads[b])] for hb, b in BONES.items()}))


if __name__ == "__main__":
    main()
