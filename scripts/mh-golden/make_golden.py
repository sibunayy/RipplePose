"""Generate golden reference fixtures from MPFB 2.0.18 itself (never from our own engine).

Run with PyPI `bpy` (see scripts/mh-golden/README.md):

    BLENDER_USER_RESOURCES=<work>/blender-user \
      <work>/venv/bin/python -I scripts/mh-golden/make_golden.py <mpfb-2.0.18.zip> <out-dir>

For each body case it creates a human through MPFB's HumanService (feet on ground, scale 0.1),
adds the `game_engine` rig, and writes:

  * all 19,158 morphed vertex positions (helpers and joint cubes included), BEFORE anything is hidden
  * the macro target stack MPFB computed (name, weight), in MPFB's order
  * every bone's head, tail, edit-bone roll and rest matrix

Coordinate frame of every number in the fixtures: metres, Y up, +Z toward the front of the figure
(Blender (x, y, z) -> (x, z, -y)), feet on the ground exactly as MPFB leaves the mesh. The lowest body
vertex height (about 0) is stored too.

Fixture binary (little-endian float32, then gzip with mtime 0):
  vertices : 19158 * 3
  bones    : for each bone in manifest order: head(3) tail(3) roll(1) matrix_local(16, row-major)

MPFB is GPL-3.0-or-later (c) MakeHuman Community; this script only drives it at build time.
"""

import gzip
import hashlib
import json
import os
import random
import struct
import sys

import bpy  # must be imported before the other Blender modules
import addon_utils

ADDON = "bl_ext.user_default.mpfb"
RIG = "game_engine"
MPFB_VERSION = "2.0.18"
VERTEX_COUNT = 19158
SEED = 20261203

MACROS = ["gender", "age", "muscle", "weight", "proportions", "height", "cupsize", "firmness"]
# MPFB defaults (TargetService.get_default_macro_info_dict): race is 0.33 each, NOT 1/3.
NEUTRAL = {
    "gender": 0.5, "age": 0.5, "muscle": 0.5, "weight": 0.5,
    "proportions": 0.5, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
    "race": {"asian": 0.33, "caucasian": 0.33, "african": 0.33},
}


def case(name, **over):
    d = json.loads(json.dumps(NEUTRAL))
    race = over.pop("race", None)
    d.update(over)
    if race is not None:
        d["race"] = race
    return name, d


def build_cases():
    cases = [case("neutral")]
    for m in MACROS:
        cases.append(case("%s-0" % m, **{m: 0.0}))
        cases.append(case("%s-1" % m, **{m: 1.0}))
    cases += [
        case("x-old-female-maxweight-minmuscle", age=1.0, gender=0.0, weight=1.0, muscle=0.0),
        case("x-child-maxheight", age=0.1875, height=1.0),
        case("x-baby-minweight", age=0.0, weight=0.0),
        case("x-old-male-maxmuscle-minweight", age=1.0, gender=1.0, muscle=1.0, weight=0.0),
        case("x-young-female-maxcup-minfirm-maxweight", gender=0.0, cupsize=1.0, firmness=0.0, weight=1.0),
        case("x-asian-only-female-mincup", gender=0.0, cupsize=0.0, race={"asian": 1.0, "caucasian": 0.0, "african": 0.0}),
        case("x-male-maxheight-maxmuscle-maxweight", gender=1.0, height=1.0, muscle=1.0, weight=1.0),
        case("x-old-female-minheight-minweight-minmuscle", age=1.0, gender=0.0, height=0.0, weight=0.0, muscle=0.0),
        case("x-female-uncommonproportions-maxheight", gender=0.0, proportions=0.0, height=1.0),
        case("x-interior-mix", gender=0.3, age=0.3, muscle=0.75, weight=0.25, proportions=0.8,
             height=0.25, cupsize=0.2, firmness=0.9,
             race={"asian": 0.2, "caucasian": 0.5, "african": 0.3}),
    ]
    rng = random.Random(SEED)
    for i in range(3):
        d = {m: round(rng.random(), 4) for m in MACROS}
        # MPFB does not normalise race weights (their sum multiplies the race targets), so a sum far
        # from 1 gives a distorted body (a sum of 2.1 collapsed a baby to 0.18 m). Keep the random
        # cases meaningful by drawing race weights that add up to 1.
        r = [rng.random() for _ in range(3)]
        d["race"] = {n: round(v / sum(r), 4) for n, v in zip(("asian", "caucasian", "african"), r)}
        cases.append(("random-%02d" % i, d))
    return cases


# Detail modifiers (Phase 3): (section, category name, side, value), applied through MPFB's own Model
# panel setters (ui/model/_modelsubpanels.py) so their opposite/side handling is what is tested.
DETAIL_CASES = [
    ("d-face", {}, [
        ("nose", "nose-scale-horiz-decr-incr", "unsided", 0.8),
        ("nose", "nose-hump-decr-incr", "unsided", 0.6),
        ("mouth", "mouth-scale-horiz-decr-incr", "unsided", -0.5),
        ("eyes", "eye-scale-decr-incr", "left", 0.7),
        ("eyes", "eye-scale-decr-incr", "right", 0.7),
        ("chin", "chin-prominent-decr-incr", "unsided", -0.4),
        ("head", "head-square", "unsided", 0.6),
        ("ears", "ear-scale-decr-incr", "left", 1.0),
        ("ears", "ear-scale-decr-incr", "right", -1.0),
        ("eyebrows", "eyebrows-angle-down-up", "unsided", 0.5),
    ]),
    ("d-body", {}, [
        ("torso", "torso-vshape-decr-incr", "unsided", 0.8),
        ("stomach", "stomach-pregnant-decr-incr", "unsided", 0.5),
        ("buttocks", "buttocks-volume-decr-incr", "unsided", -0.7),
        ("legs", "upperleg-fat-decr-incr", "left", 0.6),
        ("legs", "upperleg-fat-decr-incr", "right", 0.6),
        ("arms", "upperarm-muscle-decr-incr", "left", 1.0),
        ("torso", "measure-shoulder-dist-decr-incr", "unsided", 0.5),
        ("hip", "hip-scale-horiz-decr-incr", "unsided", 0.4),
        ("neck", "neck-scale-vert-decr-incr", "unsided", 0.3),
        ("hands", "hand-scale-decr-incr", "left", 0.5),
        ("feet", "foot-scale-decr-incr", "right", -0.5),
        ("legs", "measure-upperleg-height-decr-incr", "unsided", 1.0),
    ]),
    ("d-asym", {}, [
        ("asym", "asym-eye-3-l-r", "unsided", -0.6),
        ("asym", "asym-jaw-1-l-r", "unsided", 0.8),
        ("asym", "asymm-trunk-1-l-r", "unsided", 0.5),
    ]),
    ("d-old-female-breast", {"age": 1.0, "gender": 0.0}, [
        ("breast", "breast-dist-decr-incr", "unsided", 0.5),
        ("breast", "breast-trans-down-up", "unsided", -0.6),
        ("breast", "nipple-size-decr-incr", "unsided", 0.4),
        ("head", "head-age-decr-incr", "unsided", 1.0),
    ]),
]


def random_detail_cases(sections):
    rng = random.Random(SEED + 3)
    out = []
    names = sorted(sections.keys())
    for i in range(2):
        picks = []
        for _ in range(20):
            sec = rng.choice([n for n in names if sections[n]["categories"]])
            cat = rng.choice(sections[sec]["categories"])
            side = rng.choice(["left", "right"]) if cat["has_left_and_right"] else "unsided"
            lo = -1.0 if "opposites" in cat else 0.0
            picks.append((sec, cat["name"], side, round(lo + (1.0 - lo) * rng.random(), 4)))
        # one value per (section, category, side): the last pick wins, like moving a slider twice
        seen = {}
        for p in picks:
            seen[(p[0], p[1], p[2])] = p
        out.append(("d-random-%02d" % i, {}, list(seen.values())))
    return out


def apply_details(basemesh, details):
    """Set detail sliders the way the Model panel does: through MPFB's registered scene properties."""
    from bl_ext.user_default.mpfb.ui.model import _modelsubpanels as msp
    bpy.context.view_layer.objects.active = basemesh
    basemesh.select_set(True)
    for section, name, side, value in details:
        ident = msp._category_identifier(section, name, side)
        setattr(bpy.context.scene, ident, value)


def sweep_cases(sections):
    """Every detail slider on its own at its MPFB ends: opposed sliders at -1 and +1, simple ones at
    +1 (0 is the neutral fixture). Sided sliders are swept per side (MPFB's symmetry stays off)."""
    out = []
    for section in sorted(sections):
        for cat in sections[section]["categories"]:
            sides = ["left", "right"] if cat["has_left_and_right"] else ["unsided"]
            values = [-1.0, 1.0] if cat.get("opposites") else [1.0]
            for side in sides:
                for value in values:
                    out.append((section, cat["name"], side, value))
    return out


def run_sweep(out_dir, sections):
    """Write sweep.json + sweep.bin.gz: for each case, only the vertices that differ from the neutral
    body (uint32 index, float32 x y z in the fixture frame), as MPFB leaves the mesh (not re-grounded)."""
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    clear_scene()
    basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=dict(NEUTRAL))
    neutral = morphed_vertices(basemesh)
    blob = bytearray()
    cases = []
    for section, name, side, value in sweep_cases(sections):
        apply_details(basemesh, [(section, name, side, value)])
        coords = morphed_vertices(basemesh)
        apply_details(basemesh, [(section, name, side, 0.0)])
        changed = [i for i, (a, b) in enumerate(zip(coords, neutral)) if a != b]
        for i in changed:
            blob += struct.pack("<I3f", i, *yup(coords[i]))
        cases.append({"section": section, "name": name, "side": side, "value": value,
                      "count": len(changed), "lowestBodyY": lowest_body_y(coords)})
        if not changed:
            print("sweep: no change for", section, name, side, value)
    check = morphed_vertices(basemesh)
    if check != neutral:
        raise RuntimeError("sweep did not return to the neutral body")
    gz = gzip.compress(bytes(blob), compresslevel=9, mtime=0)
    with open(os.path.join(out_dir, "sweep.bin.gz"), "wb") as f:
        f.write(gz)
    meta = {"mpfbVersion": MPFB_VERSION, "base": "neutral", "record": "uint32 index, float32 x y z",
            "sha256": hashlib.sha256(gz).hexdigest(), "bytes": len(gz), "cases": cases}
    with open(os.path.join(out_dir, "sweep.json"), "w") as f:
        json.dump(meta, f, indent=0)
        f.write("\n")
    print("sweep", len(cases), "cases", len(gz), "bytes")


CLOTHES_BODIES = [
    "neutral", "gender-0", "gender-1", "age-0", "age-1", "weight-1", "muscle-1", "height-1",
    "x-old-female-maxweight-minmuscle", "x-male-maxheight-maxmuscle-maxweight",
]


def run_clothes(out_dir, assets_dir):
    """Write clothes.json + clothes-<body>.f32.gz: every wardrobe item fitted by MPFB's own
    HumanService.add_mhclo_asset (fit_clothes_to_human, delete groups, interpolate_weights) on 10
    bodies. Per body: each item's vertex positions in the fixture frame. Once: each item's delete
    group on the body and its bone weights (they do not depend on the body shape)."""
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "..", "mh-clothes", "wardrobe.json")) as f:
        wardrobe = json.load(f)
    macros = dict(build_cases())
    meta = {"mpfbVersion": MPFB_VERSION, "bodies": [], "items": []}
    for body in CLOTHES_BODIES:
        clear_scene()
        basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=macros[body])
        armature = HumanService.add_builtin_rig(basemesh, RIG, import_weights=True)
        flat = []
        for item in wardrobe["items"]:
            if item.get("golden") is False:
                continue
            path = os.path.join(assets_dir, item["pack"], item["mhclo"])
            atype = "Hair" if item["slot"] == "hair" else "Clothes"
            clothes = HumanService.add_mhclo_asset(path, basemesh, asset_type=atype, subdiv_levels=0)
            mw = clothes.matrix_world
            coords = [yup(mw @ v.co) for v in clothes.data.vertices]
            for c in coords:
                flat.extend(c)
            if body == "neutral":
                groups = {g.index: g.name for g in clothes.vertex_groups}
                weights = []
                for v in clothes.data.vertices:
                    weights.append(sorted([[groups[g.group], round(g.weight, 6)] for g in v.groups if g.weight > 0], key=lambda x: -x[1]))
                name = os.path.basename(path).replace(".mhclo", "").replace(" ", "_")
                dg = basemesh.vertex_groups.get("Delete." + name)
                deleted = []
                if dg is not None:
                    deleted = [v.index for v in basemesh.data.vertices if any(g.group == dg.index for g in v.groups)]
                meta["items"].append({"id": item["id"], "vertices": len(coords), "deleteVerts": deleted, "weights": weights})
        raw = struct.pack("<%df" % len(flat), *flat)
        gz = gzip.compress(raw, compresslevel=9, mtime=0)
        fname = "clothes-%s.f32.gz" % body
        with open(os.path.join(out_dir, fname), "wb") as f:
            f.write(gz)
        meta["bodies"].append({"name": body, "macro": macros[body], "file": fname,
                               "sha256": hashlib.sha256(gz).hexdigest(), "bytes": len(gz)})
        print("clothes", body, len(gz), "bytes")
    with open(os.path.join(out_dir, "clothes.json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"))
        f.write("\n")


def run_poses(out_dir, poses_dir):
    """Write poses.json + pose-<id>.bones.f32.gz / pose-<id>.mesh.f32.gz: each CC0 BVH pose (Poses 01 + 02) applied by MPFB's own
    AnimationService.import_bvh_file_as_pose to the neutral human with the *default* rig (the only
    rig MPFB loads BVH poses on). Once: every default bone's rest head/tail/matrix. Per pose: every
    bone's posed world head, tail and matrix, its rest matrix after the import (the import replaces
    the bones' rolls with the BVH's, animationservice.py 50-67, so the rest frames the pose is
    relative to change), and the posed vertices of the body (index < 13380)."""
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.animationservice import AnimationService
    addon_utils.enable("io_anim_bvh", default_set=True)
    files = []
    for root, _dirs, names in os.walk(poses_dir):
        for n in names:
            if n.endswith(".bvh"):
                files.append(os.path.join(root, n))
    files.sort(key=lambda f: (f.split(os.sep)[-4] if len(f.split(os.sep)) > 3 else "", os.path.basename(f)))
    meta = {"mpfbVersion": MPFB_VERSION, "rig": "default", "frame": "metres, Y up, +Z front", "floatsPerBone": 38,
            "bonesLayout": "posed head 3, posed tail 3, posed matrix 16, rest matrix after import 16", "boneOrder": None, "rest": None, "poses": []}
    for path in files:
        clear_scene()
        basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=dict(NEUTRAL))
        armature = HumanService.add_builtin_rig(basemesh, "default", import_weights=True)
        if meta["rest"] is None:
            bones = bone_data(armature)
            meta["boneOrder"] = sorted(bones.keys())
            meta["parents"] = {b.name: (b.parent.name if b.parent else None) for b in armature.data.bones}
            meta["rest"] = {n: {"head": bones[n][0], "tail": bones[n][1], "matrix": bones[n][3]} for n in meta["boneOrder"]}
        AnimationService.import_bvh_file_as_pose(armature, path)
        bpy.context.view_layer.update()
        mw = armature.matrix_world
        flat = []
        for n in meta["boneOrder"]:
            pb = armature.pose.bones[n]
            flat.extend(yup(mw @ pb.head))
            flat.extend(yup(mw @ pb.tail))
            flat.extend(yup_matrix(mw @ pb.matrix))
            flat.extend(yup_matrix(mw @ armature.data.bones[n].matrix_local))
        for mod in basemesh.modifiers:
            if mod.type == "MASK":
                mod.show_viewport = False
        dg = bpy.context.evaluated_depsgraph_get()
        ev = basemesh.evaluated_get(dg)
        mesh = ev.to_mesh()
        mwb = basemesh.matrix_world
        verts = [yup(mwb @ v.co) for v in mesh.vertices[:13380]]
        ev.to_mesh_clear()
        lowest = min(v[1] for v in verts)
        pid = os.path.basename(path)[:-4]
        mesh_flat = [c for v in verts for c in v]
        files_out = {}
        for kind, data in (("bones", flat), ("mesh", mesh_flat)):
            gz = gzip.compress(struct.pack("<%df" % len(data), *data), compresslevel=9, mtime=0)
            name = "pose-%s.%s.f32.gz" % (pid, kind)
            with open(os.path.join(out_dir, name), "wb") as f:
                f.write(gz)
            files_out[kind] = {"file": name, "sha256": hashlib.sha256(gz).hexdigest(), "bytes": len(gz)}
        pack = "poses01" if "poses01" in path else "poses02"
        meta["poses"].append({"id": pid, "pack": pack, "lowestY": lowest, "bones": files_out["bones"], "mesh": files_out["mesh"]})
        print("pose", pid, "lowest", round(lowest, 4))
    with open(os.path.join(out_dir, "poses.json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"))
        f.write("\n")


# RipplePose's own expression presets (src/makehuman/face.ts EXPRESSION_PRESETS; the TS test checks
# they are identical). MPFB ships none.
FACE_PRESETS = {
    "smile": {"mouthSmileLeft": 0.8, "mouthSmileRight": 0.8, "cheekSquintLeft": 0.4, "cheekSquintRight": 0.4,
              "eyeSquintLeft": 0.25, "eyeSquintRight": 0.25, "mouthDimpleLeft": 0.2, "mouthDimpleRight": 0.2},
    "frown": {"browDownLeft": 0.6, "browDownRight": 0.6, "mouthFrownLeft": 0.7, "mouthFrownRight": 0.7,
              "mouthPressLeft": 0.3, "mouthPressRight": 0.3, "mouthShrugLower": 0.3},
    "surprised": {"browInnerUp": 0.8, "browOuterUpLeft": 0.7, "browOuterUpRight": 0.7, "eyeWideLeft": 0.7,
                  "eyeWideRight": 0.7, "jawOpen": 0.45, "mouthFunnel": 0.2},
    "eyesClosed": {"eyeBlinkLeft": 1.0, "eyeBlinkRight": 1.0},
}
FACE_CASES = [
    ("smile", "neutral", {}, "smile", 1.0),
    ("frown", "neutral", {}, "frown", 1.0),
    ("surprised", "neutral", {}, "surprised", 1.0),
    ("eyes-closed", "neutral", {}, "eyesClosed", 1.0),
    ("old-female-half-smile", "x-old-female-maxweight-minmuscle", {"age": 1.0, "gender": 0.0, "weight": 1.0, "muscle": 0.0}, "smile", 0.5),
]


def run_faces(out_dir, faceunits_zip):
    """Write faces.json + face-<case>.f32.gz: MPFB's FaceService.set_expression (faceservice.py
    504-543) on a human with the Faceunits 01 targets installed in MPFB's user data, all 19,158
    vertices (MakeHuman order, Y up, metres, feet on the ground as created). The expression is a
    preset scaled by an amount and clamped, as aggregate_expression_stack (788-848) does."""
    import zipfile
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.faceservice import FaceService
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    dest = LocationService.get_user_data("targets")
    with zipfile.ZipFile(faceunits_zip) as z:
        for n in z.namelist():
            if n.startswith("targets/faceunits/") and n.endswith(".target"):
                os.makedirs(os.path.join(dest, "faceunits"), exist_ok=True)
                with open(os.path.join(dest, "faceunits", os.path.basename(n)), "wb") as f:
                    f.write(z.read(n))
    assert FaceService.is_faceunits01_installed(force_recheck=True), "faceunits not found by MPFB"
    meta = {"mpfbVersion": MPFB_VERSION, "frame": "metres, Y up, +Z front, feet on ground", "vertexCount": VERTEX_COUNT, "cases": []}
    for name, body, over, preset, amount in FACE_CASES:
        clear_scene()
        macro = case(body, **over)[1]
        basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
        expression = {}
        for unit, value in FACE_PRESETS[preset].items():
            v = value * amount
            if v > 0:
                expression[unit] = 1.0 if v > 1.0 else v
        FaceService.set_expression(basemesh, expression)
        for mod in basemesh.modifiers:
            if mod.type == "MASK":
                mod.show_viewport = False
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        ev = basemesh.evaluated_get(dg)
        mesh = ev.to_mesh()
        mwb = basemesh.matrix_world
        assert len(mesh.vertices) == VERTEX_COUNT, len(mesh.vertices)
        flat = [c for v in mesh.vertices for c in yup(mwb @ v.co)]
        ev.to_mesh_clear()
        gz = gzip.compress(struct.pack("<%df" % len(flat), *flat), compresslevel=9, mtime=0)
        fname = "face-%s.f32.gz" % name
        with open(os.path.join(out_dir, fname), "wb") as f:
            f.write(gz)
        meta["cases"].append({"name": name, "body": body, "macro": macro, "preset": preset, "amount": amount,
                              "expression": expression, "file": fname, "sha256": hashlib.sha256(gz).hexdigest()})
        print("face", name, len(expression), "units")
    with open(os.path.join(out_dir, "faces.json"), "w") as f:
        json.dump(meta, f, indent=1)
        f.write("\n")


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


def yup(v):
    return (v[0], v[2], -v[1])


# Blender Z-up -> Y-up as a matrix: (x, y, z) -> (x, z, -y)
_C = ((1, 0, 0), (0, 0, 1), (0, -1, 0))


def yup_matrix(m):
    """Convert a 4x4 mathutils.Matrix from Blender space to Y-up space: C * M * C^-1."""
    rows = [[m[r][c] for c in range(4)] for r in range(4)]
    c4 = [list(_C[0]) + [0], list(_C[1]) + [0], list(_C[2]) + [0], [0, 0, 0, 1]]
    ci = [[c4[c][r] for c in range(4)] for r in range(4)]  # inverse of a rotation = transpose

    def mul(a, b):
        return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]

    out = mul(mul(c4, rows), ci)
    return [out[r][c] for r in range(4) for c in range(4)]


def morphed_vertices(basemesh):
    """Every vertex position with all shape keys mixed in, via Blender's own 'from mix'."""
    key = basemesh.shape_key_add(name="golden_mix", from_mix=True)
    mw = basemesh.matrix_world
    coords = [tuple(mw @ v.co) for v in key.data]
    basemesh.shape_key_remove(key)
    return coords


def lowest_body_y(coords):
    # create_human(feet_on_ground=True) lifts the mesh by its lowest *body* vertex (index < 13380),
    # so this is ~0 in every fixture. Recorded so a test can assert the engine reproduces that rule.
    return min(c[2] for c in coords[:13380])


def bone_data(armature):
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="EDIT")
    mw = armature.matrix_world
    bones = {}
    for eb in armature.data.edit_bones:
        head = yup(mw @ eb.head)
        tail = yup(mw @ eb.tail)
        mat = yup_matrix(mw @ eb.matrix)
        bones[eb.name] = (head, tail, float(eb.roll), mat)
    bpy.ops.object.mode_set(mode="OBJECT")
    return bones


def write_fixture(path, coords, bones, bone_order):
    flat = []
    for c in coords:
        flat.extend(yup(c))
    for name in bone_order:
        head, tail, roll, mat = bones[name]
        flat.extend(head)
        flat.extend(tail)
        flat.append(roll)
        flat.extend(mat)
    raw = struct.pack("<%df" % len(flat), *flat)
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    with open(path, "wb") as f:
        f.write(gz)
    return hashlib.sha256(gz).hexdigest(), len(gz)


def main():
    mpfb_zip, out_dir = sys.argv[-2], sys.argv[-1]
    os.makedirs(out_dir, exist_ok=True)
    with open(mpfb_zip, "rb") as f:
        mpfb_sha = hashlib.sha256(f.read()).hexdigest()
    enable_mpfb(mpfb_zip)
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    manifest = {
        "mpfbVersion": MPFB_VERSION,
        "mpfbSha256": mpfb_sha,
        "bpyVersion": bpy.app.version_string,
        "rig": RIG,
        "frame": "metres, Y up, +Z front, feet on ground (Blender (x,y,z)->(x,z,-y))",
        "vertexCount": VERTEX_COUNT,
        "seed": SEED,
        "boneOrder": None,
        "bonesFloatsPerBone": 23,
        "cases": [],
    }
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    with open(os.path.join(LocationService.get_mpfb_data("targets"), "target.json")) as f:
        sections = json.load(f)
    if os.environ.get("GOLDEN_FACES"):
        run_faces(out_dir, os.environ["GOLDEN_FACES"])
        return
    if os.environ.get("GOLDEN_POSES"):
        run_poses(out_dir, os.environ["GOLDEN_POSES"])
        return
    if os.environ.get("GOLDEN_CLOTHES"):
        run_clothes(out_dir, os.environ["GOLDEN_CLOTHES"])
        return
    if os.environ.get("GOLDEN_SWEEP"):
        run_sweep(out_dir, sections)
        return
    all_cases = [(n, m, []) for n, m in build_cases()]
    for name, over, details in DETAIL_CASES + random_detail_cases(sections):
        all_cases.append((name, case(name, **over)[1], details))
    only = os.environ.get("GOLDEN_ONLY")
    for name, macro, details in all_cases:
        if only and not name.startswith(only):
            continue
        clear_scene()
        basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
        if details:
            apply_details(basemesh, details)
            # create_human put the feet on the ground for the macro body; MPFB's panel does not
            # re-ground after a detail change, so record the body exactly as MPFB leaves it.
        armature = HumanService.add_builtin_rig(basemesh, RIG, import_weights=True)
        if armature is None:
            raise RuntimeError("add_builtin_rig returned None")
        coords = morphed_vertices(basemesh)
        if len(coords) != VERTEX_COUNT:
            raise RuntimeError("unexpected vertex count %d" % len(coords))
        bones = bone_data(armature)
        if manifest["boneOrder"] is None:
            manifest["boneOrder"] = sorted(bones.keys())
        stack = TargetService.calculate_target_stack_from_macro_info_dict(macro)
        digest, size = write_fixture(os.path.join(out_dir, name + ".f32.gz"), coords, bones, manifest["boneOrder"])
        manifest["cases"].append({
            "name": name,
            "macro": macro,
            "details": [list(d) for d in details],
            "targetStack": [[t[0], t[1]] for t in stack],
            "lowestBodyY": lowest_body_y(coords),
            "file": name + ".f32.gz",
            "sha256": digest,
            "bytes": size,
        })
        print("golden", name, len(stack), "targets", size, "bytes")
    with open(os.path.join(out_dir, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1, sort_keys=False)
        f.write("\n")


main()
