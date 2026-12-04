# Golden references (`scripts/mh-golden`)

`make_golden.py` asks **MPFB itself** what the answer is, so the TypeScript engine can be tested against
MakeHuman rather than against our own opinion. It needs Blender as a Python module and the pinned MPFB:

```sh
W=/tmp/ripplepose-mh
node scripts/mh-pack/fetch.ts $W                                  # verified MPFB zip -> $W/download
python3.13 -m venv $W/venv && $W/venv/bin/pip install bpy==5.3.0
mkdir -p $W/blender-user
BLENDER_USER_RESOURCES=$W/blender-user $W/venv/bin/python -I scripts/mh-golden/make_golden.py \
  $W/download/add-on-mpfb-v2.0.18.zip tests/golden/fixtures
GOLDEN_SWEEP=1 BLENDER_USER_RESOURCES=$W/blender-user $W/venv/bin/python -I scripts/mh-golden/make_golden.py \
  $W/download/add-on-mpfb-v2.0.18.zip tests/golden/fixtures/sweep
```

Phase 1 writes 30 body settings (neutral; every main slider at 0 and 1; 10 extreme mixes; 3 seeded random).
Per case: all 19,158 morphed vertices, MPFB's macro target stack, and every `game_engine` bone's head, tail,
roll and rest matrix. Phase 3 adds 6 cases with detail sliders (`d-*`, `GOLDEN_ONLY=<prefix>` limits a run
to matching names) and the sweep: every detail slider side alone at −1 and +1 (simple sliders at +1), 592
bodies stored as only the vertices that moved (`sweep.json` + `sweep.bin.gz`). Numbers are metres, Y up, +Z front, feet on the ground. Output is byte-identical
between runs.

Regenerate **only** when the MPFB pin changes or cases are added: use the manual GitHub workflow
"Regenerate golden fixtures", then review the artifact and copy it in. Tolerances live in
`tests/golden/lib.ts` (vertices 0.1 mm, joints 0.5 mm, roll 0.5°, garments 0.5 mm, poses 0.5°). If a test
can't pass, do not loosen them; describe the case in the phase report.

## Clothes fixtures (Phase 4)

`GOLDEN_CLOTHES=<work>/assets` (packs from `node scripts/mh-clothes/fetch.ts <work>`) fits every
item of `scripts/mh-clothes/wardrobe.json` with MPFB's own `HumanService.add_mhclo_asset` on 10
bodies and writes `clothes-<body>.f32.gz` + `clothes.json` (gzip it to `clothes.json.gz`) for
`tests/golden/fixtures/clothes/`. The workflow does all of this.

`GOLDEN_POSES=<work>/poses` (the unzipped Poses 01/02 packs, see `scripts/mh-poses/README.md`)
applies every BVH with MPFB's own `AnimationService.import_bvh_file_as_pose` to the neutral human
on the default rig and writes `poses.json` + `pose-<id>.bones.f32.gz` (per bone: posed head, tail,
matrix, and rest matrix after the import) + `pose-<id>.mesh.f32.gz` (posed body). The repo keeps
all 41 bones files and 20 mesh files in `tests/golden/fixtures/poses/` (drop the `mesh` entry of
the others from poses.json).

`GOLDEN_FACES=<faceunits01.zip>` installs the Faceunits 01 targets into MPFB's user data, applies
`FaceService.set_expression` at the 5 settings of `FACE_CASES` (RipplePose's presets × amount) and
writes `faces.json` + `face-<case>.f32.gz` (all 19,158 vertices) for `tests/golden/fixtures/faces/`.
