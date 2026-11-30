"""Build the RipplePose mannequin from MakeHuman/MPFB CC0 assets.

Run with the PyPI `bpy` module (Blender as a Python module), never from inside the
download directory. See scripts/assets/README.md for the exact reproduction steps.

    BLENDER_USER_RESOURCES=<scratch>/blender-user \
      <venv>/bin/python -I scripts/assets/build_mannequin.py <mpfb-2.0.18.zip> <out.glb> <out.rig.json>

Produces an *uncompressed* GLB (meshopt compression is a separate gltf-transform step)
plus the rig contract JSON.

What it does:
  1. Installs + enables the MPFB extension into an isolated Blender user-resources dir.
  2. For the neutral macro state and each of the 8 morph states, creates a fresh MPFB
     human (feet on ground) with the `game_engine` rig fitted to that shape, and records
     the body-only vertex positions and the bone head positions.
  3. On the neutral human: deletes all helper geometry (keeps only the `body` vertex
     group), bakes the macro shape keys into the base, removes non-bone vertex groups,
     adds 8 shape keys (positions of each morph state, i.e. deltas from neutral),
     shades smooth, assigns one plain material, and exports a skinned glTF (Y-up).
  4. Writes jointOffsets: per morph, the bone-head delta (glTF bind space, metres,
     Y-up) for every mapped HumanBone whose delta is >= 1e-5 m.
"""

import json
import math
import sys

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


def body_indices(basemesh):
    gi = basemesh.vertex_groups["body"].index
    return [v.index for v in basemesh.data.vertices if any(g.group == gi and g.weight > 0 for g in v.groups)]


def shaped_coords(basemesh):
    """All vertex positions with the macro shape keys mixed in (world space, Z-up)."""
    keys = basemesh.data.shape_keys
    mw = basemesh.matrix_world
    if keys is None:
        return [tuple(mw @ v.co) for v in basemesh.data.vertices]
    basis = keys.reference_key
    coords = [v.co.copy() for v in basis.data]
    for kb in keys.key_blocks:
        if kb == basis or kb.mute or kb.value == 0.0:
            continue
        w = kb.value
        for i, (p, b) in enumerate(zip(kb.data, basis.data)):
            coords[i] += (p.co - b.co) * w
    return [tuple(mw @ c) for c in coords]


def bone_heads(armature):
    mw = armature.matrix_world
    return {b.name: tuple(mw @ b.head_local) for b in armature.data.bones}


def capture(macro_dict, idx):
    clear_scene()
    basemesh, armature = make_human(macro_dict, with_weights=False)
    coords = shaped_coords(basemesh)
    return [coords[i] for i in idx], bone_heads(armature)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    zip_path, out_glb, out_rig = argv[:3]

    enable_mpfb(zip_path)

    # --- morph states first (each in a fresh scene), using the neutral body index list
    clear_scene()
    probe, _ = make_human(macro(NEUTRAL), with_weights=False)
    idx = body_indices(probe)
    print("body vertices:", len(idx))

    states = {name: capture(macro(ov), idx) for name, ov in MORPHS}

    # --- neutral human, the one we export
    clear_scene()
    basemesh, armature = make_human(macro(NEUTRAL), with_weights=True)
    if body_indices(basemesh) != idx:
        raise RuntimeError("body vertex indices differ between runs")
    neutral_all = shaped_coords(basemesh)
    neutral = [neutral_all[i] for i in idx]
    neutral_heads = bone_heads(armature)

    for name, bone in BONES.items():
        if bone not in armature.data.bones:
            raise RuntimeError(f"rig {RIG} has no bone {bone} for {name}")

    mesh = basemesh.data
    # Bake the mixed macro shape into the base mesh and drop MPFB's shape keys.
    if mesh.shape_keys is not None:
        basemesh.shape_key_clear()
    inv = basemesh.matrix_world.inverted()
    for v, c in zip(mesh.vertices, neutral_all):
        v.co = inv @ Vector(c)

    # Remove helper geometry: keep only vertices of the `body` group.
    keep = set(idx)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context="VERTS")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    if len(mesh.vertices) != len(idx):
        raise RuntimeError(f"expected {len(idx)} vertices after helper removal, got {len(mesh.vertices)}")
    mw = basemesh.matrix_world
    worst = max(max(abs(a - b) for a, b in zip(mw @ v.co, n)) for v, n in zip(mesh.vertices, neutral))
    if worst > 1e-5:
        raise RuntimeError(f"vertex order changed by helper removal (max err {worst})")

    # Only bone vertex groups survive (the exporter skins by group name).
    bone_names = {b.name for b in armature.data.bones}
    for vg in list(basemesh.vertex_groups):
        if vg.name not in bone_names:
            basemesh.vertex_groups.remove(vg)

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
            local = inv @ Vector(c)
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

    neutral_y = [c[2] for c in neutral]
    print("neutral height (m):", max(neutral_y) - min(neutral_y))
    print("triangles:", sum(len(p.vertices) - 2 for p in mesh.polygons))
    for name, v in morph_max.items():
        print(f"morph {name}: max vertex delta {v:.4f} m, joint offsets {len(offsets[name])}")
    print("neutral bone heads (glTF):", json.dumps({hb: [round(x, 5) for x in to_gltf(neutral_heads[b])] for hb, b in BONES.items()}))


if __name__ == "__main__":
    main()
