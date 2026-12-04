# MakeHuman poses (Phase 5)

Turns MakeHuman's 41 CC0 BVH poses (Poses 01: 18 sitting; Poses 02: 23 sports) into RipplePose
library poses: `src/poses/catalog/makehuman.json` (committed). The app merges them into the library
by category (`src/poses/bodyPresets.ts`); thumbnails are drawn from the pose data like every other
library pose.

## Rebuild

```sh
W=/some/work/dir
node scripts/mh-pack/fetch.ts $W 5                      # pinned MPFB + pose packs, sha256-checked
mkdir -p $W/poses/poses01 $W/poses/poses02
unzip -q $W/download/poses01_cc0.zip -d $W/poses/poses01
unzip -q $W/download/poses02_cc0.zip -d $W/poses/poses02
# MPFB applies every BVH to its own default rig (needs bpy, see scripts/mh-golden/README.md)
GOLDEN_POSES=$W/poses BLENDER_USER_RESOURCES=$W/blender-user $W/venv/bin/python -I \
  scripts/mh-golden/make_golden.py $W/download/add-on-mpfb-v2.0.18.zip $W/golden-poses
npm run mh:poses:build -- $W/golden-poses $W/poses <mh-pack-dir>
```

The output is identical between runs. Names, categories and tags live in `poses.json` here; the
author comes from each pack's own listing, and the build stops if any pose is not CC0.

## How a pose is moved onto RipplePose's skeleton

MPFB loads BVH poses only on its 163-bone "default" rig (`AnimationService.import_bvh_file_as_pose`,
animationservice.py 30-95), so the input is MPFB's own result: every default bone's world matrix
posed, and at rest after the import (the import replaces the bones' rolls with the BVH's). MPFB has
no mapping to the 53-bone game_engine rig; `src/makehuman/poseRetarget.ts` is RipplePose's own:

- each game_engine bone's head and tail are carried by the default bones that hold them, which
  gives where MPFB puts that segment; its twist comes from the default bone at its head;
- bones with a single chain below them are then turned onto MPFB's exact direction;
- the pelvis, upper chest and hands (several bones hang from each, and MPFB's rig has extra bones
  there: hip bones, spine01, metacarpals) are turned to fit all their children's joints at once;
- the hips offset is MPFB's pelvis movement, then the body is put on the floor (its lowest vertex).

## Checks

`tests/golden/poses.test.ts` (with `MH_PACK_DIR`): the stored poses rebuild the converted skeleton
exactly (0.5°, 0.5 mm); every single-chain bone points where MPFB points it (0.5°); and, measured
with a budget because the rigs differ, joints within 40 mm and the posed body of 20 poses within
30 mm of MPFB's at the 95th percentile. Pictures: `MH_SCREENSHOT_SET=phase5` in
`tests/golden/screenshots.test.ts` (docs/images/makehuman-phase5).
