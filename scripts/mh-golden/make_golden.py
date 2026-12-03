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
    for name, macro in build_cases():
        clear_scene()
        basemesh = HumanService.create_human(feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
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
