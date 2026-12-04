# MakeHuman engine port — Phase 0 report

Status: **Phase 0 done, owner answered Q1–Q3. Phase 1 (below, section 10) is ready for review.**

All facts below were checked against the pinned **MPFB 2.0.18** zip (sha256 `c075b3e9…2dad`, the same file `scripts/assets/README.md` pins). Line numbers are for that exact version, so they can differ from `master`. "MH space" means MakeHuman's own space: Y up, +Z toward the front, decimetres.

## 1. Plain-English summary

- **The plan is sound.** MPFB's source is readable and does what the brief says. Everything needed to rebuild the body, joints and clothes is in the pinned zip, and it is all open to port under GPL.
- **The brief is right on the big things:** 19,158 vertices, helper geometry at vertices 13380+, 144 vertex groups, 53 game_engine bones, the four target families (96 / 144 / 108 / 228 files) and 40 measure targets.
- **Eleven details in the brief need correcting** (section 3). The ones that change the work:
  1. **Poses.** Only **two** pose packs exist (Poses 01 and 02), with **41** BVH poses in total, not "Poses 01–05 / 59 newer poses". There is no separate "system poses" pack.
  2. **MPFB can't put these poses on our skeleton.** Its BVH importer only works when the bone names match, and the BVH files use the 163-bone default rig. Mapping them onto our 53-bone skeleton is our own design, not a port.
  3. **Expressions.** MPFB ships **no** ready-made expressions (smile, frown…). Its face code uses the 52 ARKit face units from "Faceunits 01". The presets (neutral, smile, frown, surprised, eyes closed) have to be authored by us.
  4. **Clothes layering.** `z_depth` is stored but never used by MPFB, so there is nothing to port for layer order.
  5. **Joints.** The game_engine rig only uses the "centre of a joint cube" strategy (one end uses a mean of vertices). The bone twist (roll) is a fixed stored number.
  6. **Fewer files at once.** At most about **84–92** macro target files are active, not 124.
- **Open questions for you are in section 5.** The first three block Phase 1.

## 2. What was verified and matches the brief

| Brief says | Verified | Source |
| --- | --- | --- |
| `base.obj` has 19,158 vertices and 18,486 faces; helpers start at vertex 13380 | ✅ | `data/3dobjs/base.obj`; `entities/rig.py:858`, `objectservice.py:923` hard-code `index < 13380` for "body" |
| 144 vertex groups, 125 joint cubes | ✅ 125 `joint-*`, 13 `helper-*`, plus `body`, `HelperGeometry`, `JointCubes`, `Left`, `Mid`, `Right` | `data/mesh_metadata/basemesh_vertex_groups.json`. Groups are stored as index ranges, e.g. `body: [[0, 13379]]` |
| Macro target counts | ✅ race 24 + universal 72 = 96; height 144; proportions 108; breast 228 | `data/targets/macrodetails/`, `data/targets/breast/` |
| 40 `measure-*` targets | ✅ 40, stored inside `arms/ legs/ torso/ neck/ hands/ feet/` (there is no `measure/` folder) | `target.json` lists them as ordinary detail categories |
| 34 face-unit targets per race | ✅ 34 × 3 races (`data/targets/expression/units/<race>/`) | but see correction 9 |
| Breast: female only, no baby files, no average-cup+average-firmness file | ✅ | `targetservice.py:1036, 1062-1066` |
| 0.01 cutoff; excluded combinations | ✅ and also: race weights below 0.0001 are skipped | `targetservice.py:933-1111` |
| Slider defaults 0.5; race 0.33 each | ✅ | `targetservice.py:839-864`; `entities/objectproperties/humanproperties/*.json` |
| Age breakpoints baby 0 → child 0.1875 → young 0.5 → old 1 | ✅ | `macro.json` |
| 53 bones, `weights.game_engine.json` has `{weights:{bone:[[v,w]…]}}` | ✅ 53 bones | `data/rigs/standard/` |
| `.mhclo` parser, fit formula, `delete_verts` | ✅ | `entities/clothes/mhclo.py`, `clothesservice.py` |
| BVH files have 163 joints (default rig) | ✅ 163 `ROOT`/`JOINT` lines in a sample | Poses 01 zip |
| Mirror table for symmetry | ✅ `data/mesh_metadata/hm08.mirror` is a text file of `index mirrored-index side` rows | |
| AGPL code (makehuman 1.x etc.) is reference only | Followed. Nothing from those projects was opened for this report. | |

## 3. Corrections to the brief

1. **Target total.** MPFB 2.0.18 contains **1,258** `.target.gz` files, not 1,477. Macro core (96), height (144) and proportions (108) match. The `breast/` folder holds 228 files, but only **216** are the cup × firmness macro blend (3⁵ − 27 forbidden average/average files); the other 12 are ordinary detail targets (`breast-dist-*`, `nipple-point-*` …).
2. **Max active macro files.** The brief says about 124. Height and proportions each have only **one** non-empty side at any slider value (the "average" end is the base mesh and has no file). The most files at once is therefore 12 race + 16 universal + 16 height + 16 proportions + 32 breast = **92**. Over 20,000 random slider settings (simulating the MPFB algorithm exactly) the largest stack seen was **84**, and every target file it asked for exists on disk. The neutral body needs only **8** files (6 race-gender-age + 2 universal). That is good news for the 4 MB first-load budget.
3. **Height and proportions don't blend two neighbours.** Slider values between 0.49 and 0.51 (height) and exactly 0.5 (proportions) produce **no** component at all; the base mesh is used. `macro.json` also has tiny gaps (e.g. age `0.49998–0.49999` gives no components). The port must copy these boundaries literally, because the golden tests will check them.
4. **Race sliders are independent.** MPFB does not rescale them to add up to 1 (the default 0.33 × 3 = 0.99). I found no normalising code in MPFB. See question Q3.
5. **Rounding.** MPFB rounds interpolation weights with Python's `round(x, 4)`. JavaScript's `Math.round` is not the same (Python rounds half to even on the stored binary value). The engine needs a helper that reproduces Python's result; there will be a unit test for it.
6. **Joint strategies.** In `rig.game_engine.json` there are 105 `CUBE` ends and **one** `MEAN` end (106 ends on 53 bones). No `VERTEX` or `XYZ`, no `offset`, no `roll_strategy`, and no `scale_factor` header, so the relative scale is 1.0 (`rig.py:272-300`). The cube centre is the **plain mean of the cube's vertices**, not a bounding-box centre (`rig.py:931-939`). Roll is a stored number (`rig.py:364`). Turning head, tail and roll into a bone orientation uses Blender's own bone maths, which is not in MPFB. See Q6.
7. **Clothes fit.** MPFB reads offsets as `(d0, -d2, d1)` (Blender Z-up swap) and scales them with `x_size`, `z_size`, `y_size` from vertex distances along Blender X, Y, Z. In MH space this simplifies to `offset = (d0·sx, d1·sy, d2·sz)`, where each size is the current distance between the two scale-reference vertices along **that same MH axis**, divided by the stored reference (`clothesservice.py:181-185, 229`, `mhclo.py:129`). So the brief's "don't swap axes" is correct.
8. **`delete_verts` are vertices, not faces.** MPFB first drops every listed vertex that sits on a face which is only partly covered (`_conservative_mask`, `clothesservice.py:260-293`), then a Blender Mask modifier hides faces whose vertices are all in the delete group. Our port hides exactly those faces. `z_depth` is only copied into a property (`clothesservice.py:592-617`) and never used for layering, so "port z_depth" has no MPFB behaviour to follow.
9. **Faces.** `FaceService` (`faceservice.py:296-330, 504-545, 788-848`) works on the 52 ARKit face units of the "Faceunits 01" pack (CC0, 0.25 MB zip) as `!ex-` shape keys. Expressions are small JSON dictionaries (unit name → weight); several are summed and each unit is clamped to 0–1. MPFB ships no expression files (`data/expressions/README.md` says the folder is empty). The 34 per-race `expression/units` targets are an older, separate set that `FaceService` does not use.
10. **Poses.** Only **Poses 01 (18 BVH)** and **Poses 02 (23 BVH)** exist, 41 in total, all CC0. The MakeHuman system-assets pack contains **no** poses. MPFB's own BVH import (`animationservice.py:30-95`) runs Blender's BVH importer, **overwrites** the destination bone rolls with the BVH's, then copies Euler angles bone by bone. It only works when bone names match, which is true for the default rig and false for game_engine. It also has a comment saying roll compensation "fails for unknown reasons". So the offline BVH → game_engine conversion is our own algorithm. It can only be proven by a golden test against MPFB applying the same BVH to the **default** rig, then comparing world-space bone orientations.
11. **Age in years.** Not in MPFB. The only description is "baby=0.0, child=0.1875, young=0.5, old=1.0" (`humanproperties/age.json`). Our "25 years at young" mapping is a RipplePose decision, not a MakeHuman fact.

## 4. File-by-file port map

All MPFB paths are inside the extension zip (`src/mpfb/` on GitHub). New files carry the GPL header (Part 2).

### Build-time (`scripts/mh-pack/`, Node, no Blender)

| New file | Port source (MPFB 2.0.18) | Notes |
| --- | --- | --- |
| `download.ts` (pinned URLs + sha256) | n/a | MPFB zip pin as in the existing README. Pack pins in section 6. |
| `pack-base.ts` | `data/3dobjs/base.obj`; `mesh_metadata/basemesh_vertex_groups.json`; `hm08.mirror`; `basemesh_face_to_vertex_table.json.gz` | Keep all 19,158 vertices. Y-up MH space, decimetres. Don't pre-swap axes. |
| `pack-targets.ts` | `targetservice.py:415-436` (`_target_string_to_shape_key_info`) | A target line is `index dx dy dz` and `#` lines are comments. MPFB multiplies deltas by 0.1 (`scale_factor`) and swaps to Blender axes. We store raw MH deltas and apply the 0.1 at runtime. |
| `pack-rig.ts` | `data/rigs/standard/rig.game_engine.json`, `weights.game_engine.json` | Copy as-is; store `default_position`s only for tests. |
| `pack-garments.ts` | `entities/clothes/mhclo.py:40-170` | Store refs, weights, **raw** offsets (no swap), the three scale lines, `delete_verts`, `z_depth`, material, optional `.mhw` weights. |
| `pack-poses.ts` (Phase 5) | none (our design, see correction 10) | |

### Runtime (`src/makehuman/`, pure TypeScript)

| New file | Port source | Key facts to copy exactly |
| --- | --- | --- |
| `macro.ts` | `targetservice.py:896-931` (`_interpolate_macro_components`), `933-1111` (`calculate_target_stack_from_macro_info_dict`), `macro.json` | Strict `>` and `<` against `lowest`/`highest`. `round(…,4)` on both weights. Empty `low`/`high` names are skipped. Product weight must be `> 0.01` (race: `> 0.0001` first). Skip `universal` for race-gender-age. Breast only when gender component is `female`; skip names containing `averagecup-averagefirmness` or `-baby-`. Skip proportions names containing `-baby-`. Component order decides the order of the target list, so keep the loop order. |
| `targets.ts` | `targetservice.py:722-836` (load), `1158-1206` (`reapply_macro_details`) | Vertex = base + Σ weight × delta (Blender relative shape keys, values 0–1 for macros). Sum in float32. |
| `joints.ts` | `rig.py:864-940` (cube centres), `272-300` (strategy), `356-400` (bones), `302-340` (roll) | Cube centre = mean of the cube group's vertices **after** morphing. Needs Blender's roll maths (Q6). |
| `proxy.ts` | `mhclo.py:40-170`, `clothesservice.py:121-258` (fit; offset line 229), `260-350` (mask + delete group), `426-522` (`interpolate_weights`), `560-590` (custom `.mhw` weights) | Fit: `V = w0·a + w1·b + w2·c + offset ⊙ size`. Skip vertices whose reference index is out of range. Weights: Σ(human weight × ref weight) ÷ Σ(ref weights); drop below 0.001; `.mhw` replaces them. |
| `modifiers.ts` | `data/targets/target.json` | Each category has `opposites` (decr/incr, left/right). Slider −1…0 uses the "negative" target at weight −v, 0…1 uses "positive" at v. MPFB code for this is in `ui/model/_modelsubpanels.py`, which I have not yet read in full. Phase 3. |
| `face.ts` (Phase 6) | `faceservice.py` | Sum, clamp 0–1. Presets are our own data (Q4). |

### Frame of reference for golden numbers

MPFB loads `base.obj` with Blender's default axis conversion `(x, y, z) → (x, −z, y)`, scales the mesh by 0.1 (decimetres → metres) and then, with `feet_on_ground=True`, translates it up by the lowest **body** vertex (index < 13380) after the macro morph (`humanservice.py:1504-1570`, `objectservice.py:828-853, 898-925`). The golden exporter must write positions back into MH space (undo the swap) and record the feet offset, so the engine and the fixtures compare like with like. The engine has to recompute that offset after each body change.

## 5. Open questions (plain English)

**Blocking Phase 1**

- **Q1 — Poses.** Only 41 CC0 poses exist (sitting 18, sports 23). Are you happy with 41, or do you want me to look for another CC0 source? I'd also like to confirm they land under "sitting" and "sports" in the Pose Library.
- **Q2 — Expressions.** MPFB provides the 52 ARKit "face dials" but no ready-made faces. I would author five presets (neutral, smile, frown, surprised, eyes closed) by choosing dial values myself and checking them against MPFB renders. That breaks "port, never guess" a little, because the preset values are mine. Is that OK?
- **Q3 — Ancestry (race) sliders.** MPFB does not make the three race sliders add up to 1; the default is 0.33 each (0.99 total). Do you want (a) exactly MPFB behaviour, hidden for now at the default as the brief says, or (b) a "mix" control that I design (not MPFB)? My recommendation is (a) until you decide how to present it.

**Can wait**

- **Q4 — GPL consequences.** "Release under GPL" means anyone can copy the code. I am not a lawyer. This is your decision and I've done what the brief asked.
- **Q5 — Subrigs.** Some MakeHuman clothes carry their own mini-skeleton (`.mpfbskel` files). I plan to ignore them (clothes follow the body skeleton). I'll check the 15 current wardrobe items in Phase 4 and list any that need one.
- **Q6 — Bone twist (roll).** Blender computes a bone's twist from its head, tail and a stored roll with its own formula, which isn't in MPFB. I plan to reproduce that known formula and prove it with the golden tests. If it fails, I'll stop and ask.
- **Q7 — Skin influences per vertex.** Blender allows any number; the 3D library on the iPad uses up to 4. In `weights.game_engine.json`, **981 of 19,158 vertices (5.1%)** have 5–7 bones (962 have 5, 15 have 6, 4 have 7). Keeping the 4 strongest and renormalising would change those vertices slightly. I'll measure the visual error in Phase 2 and report before choosing.
- **Q8 — Age in years.** If you want the age slider to show "years", I need a rule. MPFB has none; I'd keep the plain 0–1 slider.

## 6. Pinned inputs

| Input | URL | Size | sha256 |
| --- | --- | --- | --- |
| MPFB 2.0.18 zip | see `scripts/assets/README.md` | 46 MB | `c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad` (re-verified) |
| MakeHuman system assets (CC0) | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | 281 MB | `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107` |
| Poses 01, sitting (CC0, 18 BVH) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | 1.2 MB | `67b1d14923adda85f371f81e1c529fcd058f975d0bf93848838e1a3860705b7d` |
| Poses 02, sports (CC0, 23 BVH) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | 1.6 MB | `2ed179f1837f4ec405074084b616d2678aec337d9538e26e5b5d1261c7fba163` |
| Faceunits 01 (CC0, 52 ARKit targets) | https://files.makehumancommunity.org/functional/faceunits01.zip | 0.26 MB | `d113107bd7eb59f3af4df6fc0ec29bfcc593f496d0b336aec14f086a80ce7146` |

Clothes and hair packs (Shirts 01, Pants 01, Skirts 01, Suits 01, Hair 01, Shoes 01…) are on the same server as `https://files.makehumancommunity.org/asset_packs/<pack>/<pack>_cc0.zip`. They are only needed in Phase 4, and their sha256 values will be pinned when each is downloaded. The secondary mirror (`files2`) is for fallback only.

The system-assets pack (281 MB) is large: the build will extract only the files it needs, and it never ships to users.

Licence check: every pack above lists CC0 per asset on its MakeHuman page. CC-BY packs (Hair 02/03, Shirts 02/03, Pants 02/03, and others) are **not** used. Nothing is currently unclear, so nothing has been left out.

## 7. What changed in the repo in Phase 0

- `LICENSE` (full GPL-3.0 text), `"license": "GPL-3.0-or-later"` in `package.json`, a new `README.md`, and a licence section at the top of `CREDITS.md`.
- Settings → About → "Source & Licences" now names the licence and links the public source (`github.com/sibunayy/RipplePose`).
- This report.
- The checks pass: typecheck clean, 614 unit tests pass. The e2e tests were not re-run (no browser installed in this session).

## 8. Source header for ported files

```ts
/*
 * Ported from MPFB 2 (GPL-3.0-or-later), © MakeHuman Community:
 *   src/mpfb/<path>.py  (lines <a>-<b>)
 * RipplePose is free software: you can redistribute it and/or modify it under the
 * terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later version.
 * It is distributed WITHOUT ANY WARRANTY; see the LICENSE file.
 */
```

## 9. iPad test list (Phase 0)

1. Open https://sibunayy.github.io/RipplePose/ once this branch is deployed (nothing else about the app should look different).
2. Tap the gear → scroll to **About & Device Info** → open **Source & Licences**. You should see the licence sentence and a link to the GitHub page. The link should open the repository in a new tab.
3. Close Settings and confirm posing, sliders and the library all work exactly as before.

## 10. Phase 1 report — quick fix + foundations

Owner's answers: Q1 41 poses is enough; Q2 author expression presets only if MakeHuman's own data can't supply them; Q3 copy MPFB's race behaviour exactly and keep the three ancestry sliders hidden at the MPFB default.

### Done
- **Gut slider removed.** Hidden from the Body panel; every old save loads with Gut neutral (0.5), whatever it stored (`src/doc/schema.ts`). The two stale unit tests and three e2e specs were updated.
- **Pack pipeline (`scripts/mh-pack/`).** `sources.json` pins the MPFB zip and the later phases' packs (poses, face units, system assets) with sha256 and URL; `fetch.ts` downloads and verifies; `build.ts` writes `base.bin` (all 19,158 vertices, 18,486 quads, UVs, mirror table), `base.meta.json` (144 vertex groups, face groups), 1,258 per-target `.bin.gz` files, macro/target JSON, the rig and the skin weights (`.bin`), and a hashed `manifest.json`; `validate.ts` checks them. Output is 38 MB in total (targets are fetched lazily, never all at once). Builds are byte-identical (CI builds twice and diffs).
- **Golden harness (`scripts/mh-golden/make_golden.py`).** Drives MPFB's own `HumanService` + `game_engine` rig and writes 30 cases (neutral; each main slider at 0 and 1; 10 extreme mixes; 3 seeded random) to `tests/golden/fixtures/` (5.6 MB gzip): all 19,158 morphed vertices, MPFB's target stack, and every bone's head, tail, roll and rest matrix. Output is byte-identical between runs.
- **Golden tests (`tests/golden/`).** Fixtures are hash-checked; with `MH_PACK_DIR` set, the packed base mesh + targets, summed with MPFB's own stack, reproduce MPFB's body in all 30 cases. **Worst error 0.034 mm** (tolerance 0.1 mm), found in `x-baby-minweight`. The tolerances table from Part 7 is in `tests/golden/lib.ts`; failures print the worst vertex with both values.
- **CI.** `check` now caches the pinned download, builds the packs twice, diffs, validates, runs the golden tests with `MH_PACK_DIR`, and uploads the pack as an artifact. A manual workflow `golden-regenerate.yml` regenerates fixtures and uploads them (it never commits).
- **Windows paths gone.** `build-wardrobe.ts`, `build-animals.ts`, `build-props.ts` no longer contain `C:\Users\Nathan\…`; they require `SOURCE_DIR` and use the OS temp folder.

### Not done / honest gaps
- **Animal and prop sources are not pinned downloads.** Those scripts need hand-collected GLBs (Quaternius, Kenney, poly.pizza) and I don't hold the original files to hash. They now fail fast with a clear message. The wardrobe builder is retired in Phase 4 and its replacement will use the pinned CC0 packs. Say if you want me to pin the animal/prop downloads now.
- **No engine yet,** so the golden tests prove the *data and file format*, not `macro.ts`. The stack-from-sliders check is Phase 2's first test.
- **Joints, roll, garments, poses, expressions** have no fixtures yet beyond the bone data already in the 30 body cases.
- **No perf numbers or screenshots** yet (nothing runs in the app). The perf panel and spec arrive with the engine in Phase 2.
- Not run locally: the WebKit e2e projects (CI runs them).

### New findings
- **Race weights really are unnormalised** (supports your Q3 answer). My first random test cases had race weights adding up to 2.1, and MPFB produced a 0.18 m "baby". I normalised the random cases to add up to 1; the engine copies MPFB exactly and the sliders stay hidden at 0.33 each (sum 0.99).
- The old app's neutral body used race 1/3 each; MPFB's default is 0.33 each. Phase 2 uses 0.33, so the new neutral differs from the old neutral by about 1%.
- **Breast folder:** 216 macro files + 12 detail targets (corrects section 3, item 1).
- Heights at the extremes (MPFB, young adult): min 1.30 m, max 2.37 m (neutral 1.66 m); tallest tested mix 2.43 m.
- MakeHuman bodies are about 1.66 m tall at neutral, so the old app's "limbs never long enough" is the 8-morph approximation, not the data.

### iPad test list
1. Open the app → Selected → Body. The **Gut** slider is gone; Breast, Glutes, Weight, Muscle still work.
2. Open an old project that used Gut (any saved figure): it opens with a normal belly and no errors.
3. Nothing else should look different (the new body engine arrives in Phase 2).

## 11. Phase 2 report — body engine

### Done
- **The figure is MakeHuman's own body.** `macro.ts` (targetservice.py 896-1111), `targets.ts` and `joints.ts` (rig fitting + Blender's `vec_roll_to_mat3_normalized`, armature.cc 2743-2870) run in a Web Worker (`engine.worker.ts`) behind `EngineCore`. `mesh.ts` builds the render mesh from MPFB's `body` + eye-helper face groups (13,524 vertices, 27,036 triangles) with the game_engine skin weights (top 4 per vertex, renormalised; 608 vertices trimmed, Q7 → Phase 5). `modifiers.ts` ports MPFB's detail modifiers (`_modelsubpanels.py` 236-259, 283-322); the only one in use so far is the buttocks volume that replaces the old Glutes sculpt.
- **Main sliders, MakeHuman's full range:** gender, age, muscle, weight, height, proportions, breast size (cupsize) and breast firmness (shown while the figure leans female). Race stays hidden at MPFB's 0.33 each.
- **Bone frames unchanged.** The skeleton follows Blender's glTF exporter convention like the old file did, so every saved pose, hand shape and joint limit keeps its meaning. Checked: with the old file's race weights the engine's skeleton equals the old one to 0.0007 mm / 0.024°.
- **Old saves open (schema v7).** `src/doc/bodyMigration.ts`: sex → gender; age keeps 25 years at the young-adult point (v6 0.4 → 0.5, child end → MPFB 0.1313, the age the old child morph was built at); weight/muscle/height −1…1 → 0…1; breast → cupsize; gut dropped; glutes → the `buttocks/buttocks-volume-decr-incr` detail. Unit-tested, including a full v6 document.
- **Removed:** the procedural breast/gut/glutes sculpts, the 8-morph mannequin from the app, its builder and `validate:mannequin`. The old file is kept at `scripts/assets/reference/mannequin-v6.glb`, unshipped, only for the legacy garments' build/validation (Phase 4 replaces them) and the joint-limit/IK tests.
- **Kept:** anime/chibi/heroic as a bone-proportion layer on top of the engine body, VRM bone names, rotation-only posing.
- **Loading:** targets are fetched lazily (`packLoader.ts`, cache-first, `?v=<sha>`), kept in an LRU cache in the worker (40 MB cap) and in Cache Storage for offline use; MPFB's default body's 8 targets plus the base files are precached by the service worker (13 files, **1.7 MB**). After each body the worker prefetches the neighbouring slider values. Requests are coalesced per frame; a request superseded before it is sent is dropped. Results come back as transferred buffers.
- **Measuring:** `?perf` shows a small engine readout; `tests/e2e/makehuman-perf.spec.ts` drags all 8 sliders and attaches the numbers. CI builds the pack, installs it into the app and hands it to the e2e jobs.

### Golden results (tolerances unchanged)
| Check | Cases | Worst | Tolerance |
| --- | --- | --- | --- |
| Macro target stack = MPFB's | 30 | exact | exact |
| Vertices (engine vs MPFB) | 30 | 0.034 mm (`x-baby-minweight`) | 0.1 mm |
| Joint heads/tails | 30 | 0.021 mm | 0.5 mm |
| Bone rotation (roll) | 30 | 0.25° (short bones at baby age: `ball_l`, `index_02_l`) | 0.5° |

Comparison pictures (MPFB's body from Blender left, RipplePose right, tinted red where they differ by 0.1 mm — nothing is red): `docs/images/makehuman-phase2/` (regenerate with `tests/golden/screenshots.test.ts`).

### Performance (Chromium, this container; WebKit iPad numbers come from the CI `webkit-ipad` run of the perf spec)
| Budget | Target | Desktop | iPad (Chromium emulation) |
| --- | --- | --- | --- |
| Engine per slider change (median) | ≤ 8 ms | 1.9 ms | 1.9 ms |
| Full rebuild (worst run) | ≤ 50 ms | 15.6 ms | 9.7 ms |
| Main thread per new body (median) | ≤ 4 ms | 1.4 ms | 1.6 ms |
| Main thread worst (first run, cold JIT) | | 15.8 ms | 8.7 ms |
| Legacy garment refit (median) | | 0.4 ms | 0.5 ms |
| First load (MakeHuman files) | ≤ 4 MB | 1.7 MB | 1.7 MB |
| Engine start-up | | 129 ms | 156 ms |
| Target cache after all sliders | ≤ 60 MB engine memory | 13.5 MB (164 targets) | 13.5 MB |

### Not done / honest gaps
- **Budgets on a real iPad are not measured yet.** CI's WebKit runs are on a Linux machine pretending to be an iPad. Please open `…/RipplePose/?perf` on your iPad and send me a screenshot of the readout after dragging a few sliders.
- **Engine memory** is bounded by design (40 MB target cache + ~2 MB of working buffers) but not measured with a memory profiler.
- **The worst main-thread time** is the first body after loading (about 9-16 ms here) before the browser has warmed up; later changes are 1-2 ms.
- **Clothes and hair** are the old garments riding the new body (fitted to the neutral body, as before). They can poke through at extreme sliders; Phase 4 replaces them with MakeHuman's own garments.
- The other detail sliders (face, torso, limbs) are wired in the engine but have no panel yet.

### iPad test list
1. Open https://sibunayy.github.io/RipplePose/ — a figure appears (first visit downloads about 2 MB of body data).
2. **Selected → Body:** drag Gender, Age, Muscle, Weight, Height, Proportions and Breast size end to end. The body should change smoothly with no stutter; Age 0 is a baby, Age 1 is elderly.
3. Set Gender towards Female: **Breast firmness** appears. Towards Male: it hides.
4. Pose an arm, then change Weight: the pose stays.
5. Try Anime, Chibi and Heroic styles: they still work on top of the new body.
6. Open a project you saved before this update: the figure looks close to how it did (25-year-olds stay 25; glutes become MakeHuman's buttocks setting).
7. Turn on Airplane mode after using the app once and reload: the figure still loads.
8. Optional: open `https://sibunayy.github.io/RipplePose/?perf` and screenshot the black readout (bottom left) after dragging sliders.

## 12. Phase 3 report — detail sliders

### Done
- **All 234 MakeHuman detail sliders** are in **Selected → Body → Details**, from MPFB's own `target.json` (the same list its Model panel draws, `ui/model/_modelsubpanels.py` 225-234, 380-414). Ranges follow MPFB: a slider with opposite targets runs −1…1, a single target 0…1 (lines 392-394). Sided sliders have separate left and right values and no unsided one (lines 35-43, 86-90). The engine part (`modifiers.ts`, lines 236-259 and 283-322) was ported in Phase 2; this phase adds the panel.
- **Readable names** (`src/makehuman/detailCatalogue.ts`): MPFB shows raw names such as `upperarm-scale-horiz-decr-incr`; RipplePose shows "Upper arm width" with "Less/More" ends. Where two sliders in one part would share a name, the direction is added ("Nose position down/up"). `measure-*` sliders say "(measured)". Unit tests check every one of the 234 has a unique, valid name and key.
- **Measure group first** (like MakeHuman's Measure tab): MPFB's 20 `measure-*` sliders, which it spreads over its arms, hands, legs, feet, neck and torso sections (its own `measure` section is empty), gathered as Torso (bust, underbust, waist, hips, shoulder width, front chest, nape to waist, waist to hip), Neck (girth, length), Arms (upper arm and forearm length, upper arm and wrist girth) and Legs (thigh and lower leg length, thigh, knee, calf and ankle girth). They shape both sides at once in MPFB too.
- **The other 214, grouped for a small screen:** Face (forehead, eyebrows, eyes, nose, cheeks, mouth, chin & jaw, ears), Head & neck, Torso (torso, chest, stomach, hips, buttocks, pelvis, genitals), Arms & legs (arms, hands, legs, feet), Asymmetry. MPFB lists its sections alphabetically; within a part, sliders are sorted by name as MPFB does.
- **Search** across all parts, **Changed only** (with a count), **Reset <part>** (one undo step), double-tap a label to reset one slider, a drag is one undo step.
- **Mirror left/right** mirrors a move to the other side for opposed sliders only, exactly like MPFB's symmetry option (`_set_opposed_modifier_value`, lines 289-296). **Deliberate difference:** it starts *on* in RipplePose (MPFB starts with it off) so a symmetric face is one drag on an iPad; untick it for left/right sliders.
- Values are stored in `body.details` (schema v7, unchanged); a slider at 0 is not stored.

### Golden results (tolerances unchanged)
**Every slider on its own (the Phase 3 "done when"):** `GOLDEN_SWEEP=1 make_golden.py` asks MPFB for the body with each slider side at −1 and +1 (simple sliders at +1; 0 is the neutral fixture): 592 bodies, stored as only the vertices that moved (`tests/golden/fixtures/sweep/`, 7.6 MB). `tests/golden/sweep.test.ts` runs all 592 through the engine on every CI run: **worst 0.0042 mm** (`genitals/penis-length-decr-incr` at +1), tolerance 0.1 mm. This includes every measurement slider at both ends, so limb lengths reach MakeHuman's own extremes.

Six more MPFB fixtures mix many detail sliders, made by `scripts/mh-golden/make_golden.py` through MPFB's own panel properties (the 30 Phase 1 fixtures are byte-identical): a face set, a body set (raises the feet 10 cm, see note), asymmetry, an old female with chest details, and two random sets of 20 sliders.

| Check | Cases | Worst | Tolerance |
| --- | --- | --- | --- |
| Vertices, each slider alone at −1/+1 | 592 | 0.0042 mm | 0.1 mm |
| Vertices (engine vs MPFB) | 6 mixed detail cases | 0.0038 mm (`d-body`) | 0.1 mm |
| Joint heads/tails | 6 | 0.0014 mm | 0.5 mm |
| Bone rotation (roll) | 6 | 0.053° | 0.5° |
| All 36 cases together | 36 | unchanged from Phase 2 | |

Note on standing on the floor: MPFB grounds a figure once, when it is created (`humanservice.py` 1562-1564), and its panel does not re-ground after a detail change, so a long-legs detail pushes MPFB's feet below the floor. RipplePose always stands the figure on the floor. The golden tests compare shapes with MPFB's figure shifted to stand on the floor (`loadGroundedFixture` in `tests/golden/lib.ts`), which moves every vertex by the same amount and changes no tolerance.

Comparison pictures: `docs/images/makehuman-phase3/` (`MH_SCREENSHOT_SET=phase3` with `tests/golden/screenshots.test.ts`).

### Performance (Chromium, this container)
| Budget | Target | Result |
| --- | --- | --- |
| Engine per detail change (median / worst of 40) | ≤ 8 ms | 2.0 ms / 2.8 ms |
| Main thread per detail change (median / worst) | ≤ 4 ms | 1.2 ms / 2.5 ms |
| Extra download per detail slider | | one target file the first time it moves (a few KB to ~100 KB), then cached |

### Not done / honest gaps
- The slider list (`target.json`) is precached with the app, so Details opens offline; a detail slider's *shape file* is downloaded the first time that slider moves, so a slider never moved before needs a connection once.
- Face details are small on a full-body view; zoom in to see them.
- With **Mirror** on, a left/right slider shows one combined slider. If the two sides already differ (an old save, or after editing with Mirror off) the combined slider shows the left value, and moving it sets both sides to the same value.

### iPad test list
1. **Selected → Body → Details** (tap to open). It shows **Measure → Torso** first. Drag **Waist** and **Shoulder width**; tap **Legs** and drag **Thigh length** end to end.
2. Tap **Face → Nose**, drag **Nose hump** to the right and zoom in on the face: the nose changes.
3. Tap **Arms & legs → Arms**, drag **Upper arm width (both)**: both arms change together.
4. Untick **Mirror left/right**: the arm sliders split into L and R; drag only L.
5. Type "ear" in the search box: every ear slider appears, from any part.
6. Tick **Changed only**: just the sliders you moved are listed. Tap **Reset these**, then two-finger tap to undo.
7. Double-tap a slider's name: it goes back to 0.

## 13. Phase 4 report — clothes, shoes and hair

### Done
- **Runtime fitting, ported from MPFB** (`src/makehuman/proxy.ts`, port of `services/clothesservice.py`): `fit_clothes_to_human` (121-258: each garment vertex = its 3 body vertices mixed by its weights + its offset scaled by the body's size along each axis), `_conservative_mask` + `update_delete_group` (260-350: the body faces a garment hides), and `interpolate_weights` (426-522: the garment's bone weights). `.mhclo` reading is `src/makehuman/mhclo.ts` (port of `entities/clothes/mhclo.py` 41-180). Offsets stay in MakeHuman's Y-up frame, the same arithmetic as MPFB's axis swap.
- **The wardrobe is rebuilt from MakeHuman's CC0 packs** (`scripts/mh-clothes/build.ts` + `wardrobe.json`, pinned pack URLs with sha256): **23 items** — tops: tee, sweater, jacket, polo (new), tank (new); bottoms: shorts, pants, cargo (new), long skirt, tiered skirt (new); **shoes (new slot)**: sneakers, dress shoes, boots, ballet flats; fedora hat; 8 hairstyles. Each item is a small file (`public/models/wardrobe/<id>.bin.gz`, 9-460 KB, 2.5 MB in all, precached for offline use) holding MPFB's fitting data, triangles, the body vertices it hides and its bone weights.
- **Licence gate:** an item is used only if its pack listing *and* its own file say CC0. The old "Long Messy" hair (`o4saken_long01`) says CC BY 4.0 inside its file, so it was replaced by culturalibre's `hair_06` (CC0). Every item is listed in `CREDITS.md`.
- **In the app** (`src/character/mhWardrobe.ts`): the garments are fitted to the live body whenever its shape changes (the worker now also returns the full 19,158-vertex MakeHuman mesh), given the body's style proportions (`bakeLikeBody`), and skinned to the same skeleton, so they follow every pose and every body slider. Body faces under a garment are hidden like MPFB's mask modifier. Layers use MakeHuman's `z_depth` order. The old nearest-vertex binding and clearance hacks are no longer used for clothes (the code is deleted in Phase 7); the cape and glasses are still RipplePose's own.
- **UI:** Style → Clothes gains Polo, Tank, Cargo, Tiered Skirt and a **Shoes** row (Barefoot / Sneakers / Dress / Boots / Flats) with 4 shoe colours. Clothing presets keep your shoes. Saved scenes without shoes open barefoot (no schema change: `shoes` is optional).

### Golden results (tolerances unchanged)
MPFB itself fitted all 23 items on 10 bodies (`GOLDEN_CLOTHES=<assets> make_golden.py`, `HumanService.add_mhclo_asset`; fixtures in `tests/golden/fixtures/clothes/`, 6.8 MB). `tests/golden/clothes.test.ts`:

| Check | Cases | Worst | Tolerance |
| --- | --- | --- | --- |
| Garment vertices (our fit on our body vs MPFB's fit on MPFB's body) | 23 items × 10 bodies | 0.183 mm (`age-0`, the old medium-clean hair) | 0.5 mm |
| Hidden body vertices | 23 items | identical | exact |
| Bone weights | 23 items | 5.4e-7 | |

Fitted on MPFB's own body our fit matches to 0.001 mm; the 0.18 mm is the body's own 0.03 mm difference amplified by a few hair rows whose fitting weights extrapolate (up to ±6.6), as in MPFB.

Comparison pictures (garments tinted red at 0.5 mm): `docs/images/makehuman-phase4/` — neutral (tee, pants, sneakers, short hair) 0.142 mm; female (tank, tiered skirt, flats, long hair) 0.004 mm; male (polo, cargo, boots, short messy) 0.016 mm; child (tee, shorts, sneakers) 0.003 mm; old heavy female (sweater, skirt, flats, braid) 0.052 mm; tall muscular heavy male (jacket, pants, dress shoes, fedora) 0.005 mm. Made with `MH_SCREENSHOT_SET=phase4` and `tests/golden/screenshots.test.ts`.

### Poke-through in 20 library poses
- **Rendered check:** 4 outfits × 20 library poses from every category (`WARDROBE_SHOTS=<dir> WARDROBE_POSES=… npx playwright test makehuman-wardrobe -g "pose sheet"`). **No skin shows through any garment** in the 80 renders. The one visible problem: the **long jacket** (Suits 01's coat reaches the floor) is pierced by the legs in kicks and wide strides, and long skirts do the same in the widest poses. That is garment against limb, which needs cloth simulation; MPFB doesn't have it either.
- **Measured** (`tests/golden/pokethrough.test.ts`, 5 outfits × the same 20 poses): how much further posing pushes each garment vertex into the skin under it than at rest. Most items stay within a few mm; the largest numbers are skirts against legs (up to 81 mm, slide tackle) and fabric sliding over bending joints (hips while sitting, 40-46 mm on the pants measure, which the renders show as creasing, not skin). The test guards against this getting worse (budget 90 mm); it is not a "zero" claim.

### Performance (this container)
| Budget | Result |
| --- | --- |
| Fit one garment to a new body | 0.003-0.12 ms (jacket, 9,980 vertices, is the largest) |
| Read one garment file | 0.02-0.4 ms after download |
| Download | 9-460 KB per item, once (precached) |
| Refit after a body change | runs only when the body shape or proportions change, never per pose edit |

### Not done / honest gaps
- No cloth simulation: long coats and skirts can be pierced by the legs in extreme poses (see above).
- Shoes use one colour; the MakeHuman textures (fabric patterns) are not used yet — garments are flat colours like before.
- The old clothing GLBs and their builder stay in the repo until Phase 7 deletes them; the app no longer loads them.

### iPad test list
1. **Selected → Style → Clothes**: tap **Polo** and **Cargo**. They fit the figure; no skin shows through.
2. Tap **Shoes → Sneakers**, then try **Boots**, **Dress**, **Flats**, and a shoe colour. **Barefoot** removes them.
3. Go to **Body** and drag **Weight**, **Height** and **Gender** end to end: the clothes and shoes follow the body.
4. **Pose → Library**: try a sitting and an action pose. Clothes bend with the body.
5. **Style → Hair**: try every hairstyle, including the new **Long Messy**.
6. Turn on airplane mode and reload: clothes still load.

## 14. Phase 5 report — MakeHuman poses

### Done
- **41 CC0 poses** from MakeHuman's community packs (Poses 01: 18 sitting; Poses 02: 23 sports) are in the pose library, merged into the existing categories: 23 Sitting, 9 Action, 6 Dynamic, 2 Standing, 1 Lying down. Each has a name, tags (all have `makehuman`), and the author; the library draws its thumbnail from the pose like every other library pose. `src/poses/catalog/makehuman.json` (171 KB, 23 KB gzipped) is committed; `src/poses/bodyPresets.ts` merges it.
- **Built offline from MPFB's own result** (`scripts/mh-poses/`, README there): MPFB loads BVH poses only on its 163-bone default rig, so `make_golden.py` (`GOLDEN_POSES`) runs MPFB's `AnimationService.import_bvh_file_as_pose` (animationservice.py 30-95) on the neutral human for every BVH and records each default bone's posed world matrix, its rest matrix *after* the import, and the posed body. `scripts/mh-poses/build.ts` then moves each pose onto RipplePose's 53-bone game_engine skeleton with `src/makehuman/poseRetarget.ts`. The pinned packs (sha256 in `scripts/mh-pack/sources.json`) are checked; the build stops if any pose is not CC0.
- **The retarget is RipplePose's own** (MPFB has no default → game_engine mapping): each game_engine bone's head and tail are carried by the default bones holding them (T = posed · rest⁻¹), its twist is that of the default bone at its head, and a final swing turns it onto MPFB's exact direction. The pelvis, upper chest (spine_03) and hands — where MPFB's rig has bones ours lacks (hip bones, spine01, metacarpals) — are instead turned to fit all their children's joints at once (Horn's least-squares rotation). With the plain rule for every bone the fingers landed up to 99 mm from MPFB's; with the fit, 33 mm.
- **Found on the way: MPFB's import changes the bone rolls.** `import_bvh_file_as_pose` overwrites every bone's roll with the BVH's (lines 50-67, "This will ruin the roll values"), so the rest frame a pose is relative to is the *post-import* one. Using the original rest left every bone with a constant hidden twist (shoulders ~70°, fingers ~60°) that bone directions don't show. The fixture now stores the post-import rest matrix (38 floats per bone).
- **Joint limits:** MakeHuman's poses go past RipplePose's hand-tuned joint limits (lotus knees, cyclists' fingers, etc.: 473 bone rotations over 41 poses differ by more than 1° after clamping). Since the posed body matches MPFB (below), they are MPFB's real poses, so they are **applied unclamped** (`PosePreset.source`, LibraryPanel). Joint limits still apply to anything you drag afterwards.

### Golden results (tolerances unchanged)
`tests/golden/poses.test.ts` (fixtures `tests/golden/fixtures/poses/`, 3.6 MB: all 41 bone files + 20 posed bodies):

| Check | Cases | Worst | Limit |
| --- | --- | --- | --- |
| Stored library pose, applied in the app, vs the conversion: bone direction | 41 poses × 52 bones | 0.004° | 0.5° (`poseDeg`) |
| … joint position | 41 × 52 | 0.027 mm | 0.5 mm (`jointMm`) |
| Bone direction vs MPFB, every single-chain bone (48 per pose) | 41 × 48 | 0.004° | 0.5° (`poseDeg`) |
| Direction vs MPFB, the 4 fitted bones (pelvis, spine_03, hands) | 41 × 4 | 11.8° (milkman_sit_01a, upper chest) | budget 15° (measured: rigs differ) |
| Joint position vs MPFB | 41 × 52 | 32.6 mm (cyclist, thumb tip) | budget 40 mm (measured) |
| Posed body vs MPFB's posed body, 95th percentile | 20 poses | 26.8 mm (push-ups) | budget 30 mm (measured) |

Posed body, per pose (vertex distance to MPFB's own posed body, MPFB uses its 163-bone weights, we use the 53-bone game_engine weights): median 0.2-19.6 mm (most under 8 mm), worst vertex 14-71 mm, always at the hips/thighs (MPFB's extra hip bones), the upper chest or the toe tips. These are differences of rig, not of pose: there is no exact answer for the two rigs, so these are budgets, not tolerances, and the side-by-side renders are the acceptance check.

**20 side-by-side renders** (MPFB left, RipplePose right, ours tinted red at 30 mm): `docs/images/makehuman-phase5/` — Poses 01 (Chair Twist, Chair Natural, Lotus, Floor Leg Stretch, Chair Legs Crossed, Floor Regret, Swinging, Armchair Wine Glass, Ground Sit, Floor Relaxed) and Poses 02 (Archer Hero, Floating, Gymnastics 1, Push-up, Yoga Cobra, Yoga Triangle, Snorkel Diver, Cyclist Waving, Tennis Serve, Freestyle Swim). Every pose reads the same; the red patches are hip/thigh skin shape, not limb placement. Made with `MH_SCREENSHOT_SET=phase5` in `tests/golden/screenshots.test.ts`.

### Performance
| | Result |
| --- | --- |
| Convert all 41 poses (offline) | 0.16 s (plus ~1 min of MPFB in Blender) |
| App download | +23 KB gzipped (in the main bundle, precached) |
| Applying a MakeHuman pose | same as any library pose (rotations only, no engine run) |

### Not done / honest gaps
- The pose is converted on the neutral body. On other bodies the same rotations are applied (as for every library pose), so hands can land slightly differently for very different proportions.
- RipplePose's rig has no hip, upper-spine or metacarpal bones, so hips and knuckles can't match MPFB exactly (above).
- The 4 fitted bones (pelvis, upper chest, hands) point up to 12° from MPFB's segment so that the legs, shoulders, neck and fingers land closer; everything below them points exactly as in MPFB.

### iPad test list
1. **Pose → Library**, type **makehuman** in the search box: 41 poses.
2. Tap the **Sitting** chip and pick **Lotus**: legs crossed, hands on knees, sitting on the floor. Undo takes it back in one step.
3. Try **Cyclist Waving** (Sitting), **Yoga Cobra** (Lying down), **Archer Hero** and **Tennis Serve** (Action).
4. With a MakeHuman pose on, drag a hand: it moves normally.
5. Put clothes on (Style → Clothes) and pick **Floating**: clothes follow.
6. Turn on airplane mode, reload, and apply a MakeHuman pose: it works offline.

## 15. Phase 6 report — facial expressions

### Done
- **Face units in the engine** (`src/makehuman/face.ts`, port of `services/faceservice.py`: 59-112 `ARKIT_FACEUNITS`, 504-543 `set_expression`, 788-848 `aggregate_expression_stack`). The 52 ARKit face units of the CC0 **Faceunits 01** pack are ordinary MakeHuman targets; the pack build (`scripts/mh-pack/build.ts`) now adds them as `targets/faceunits/<unit>.bin.gz` (52 files, 352 KB; every unit must be listed as CC0 by the pack, or the build stops). An expression is face unit → weight, summed and clamped to 0-1 like MPFB.
- **Applied after the skeleton** (`engineCore.ts`): MPFB adds expressions as shape keys after the rig is fitted, so the engine fits the joints on the body first, then adds the face. A smile never moves a bone or the feet (checked by the golden test).
- **Five presets — our own data.** MPFB ships no expressions (`data/expressions/README.md`: "intentionally empty") and the MakeHuman system assets have none, so, as agreed, the presets are authored from the face units: **Neutral**, **Smile** (mouth smile, cheek and eye squint, dimples), **Frown** (brows down, mouth frown and press, lower lip shrug), **Surprise** (brows up, eyes wide, jaw open, a little funnel), **Eyes shut** (both blinks). Values are in `EXPRESSION_PRESETS`.
- **In the app:** Pose → Controls has an **Expression** card: the 5 presets and a **Strength** slider (0-100%, one undo step per drag). Saved per figure (`expression: { preset, amount }`, optional, no schema change; old scenes open neutral). The face units the presets use are precached for offline use. Imported custom models don't show the card.

### Golden results (tolerances unchanged)
MPFB's own `FaceService.set_expression` with the Faceunits 01 targets installed (`GOLDEN_FACES=<faceunits01.zip> make_golden.py`; fixtures `tests/golden/fixtures/faces/`, 0.9 MB). `tests/golden/faces.test.ts`, all 19,158 vertices:

| Setting | Worst vertex | Tolerance |
| --- | --- | --- |
| Smile 100%, neutral body | 0.0025 mm | 0.1 mm |
| Frown 100%, neutral body | 0.0025 mm | 0.1 mm |
| Surprise 100%, neutral body | 0.0026 mm | 0.1 mm |
| Eyes shut 100%, neutral body | 0.0027 mm | 0.1 mm |
| Smile 50%, old heavy female body | 0.0045 mm | 0.1 mm |

The skeleton is bit-identical with and without an expression. The fixtures' face-unit weights are checked against the app's presets, so the two can't drift apart. Pictures (head only, red = 0.1 mm): `docs/images/makehuman-phase6/` — no red anywhere. Made with `MH_SCREENSHOT_SET=phase6`.

### Performance
| | Result |
| --- | --- |
| Engine time for an expression change | 1.5 ms median, 2.2 ms worst (40 runs) |
| Download | the presets use 24 of the 52 face units (about 100 KB), precached with the first load (first load now 1.80 MB) |
| Main thread | the same re-bake as a body slider (only when the face changes, never per pose edit) |

### Not done / honest gaps
- The presets are RipplePose's own choices, not MakeHuman's (none exist).
- The eyeballs don't follow "look" units (no preset uses them); the eye sockets and lids do move.
- Clothes and hair refit when the face changes (the hat and hair follow the head shape), which is correct but costs the same as a body change.

### iPad test list
1. Select the figure → **Pose → Controls → Expression**: tap **Smile**. The face smiles.
2. Drag **Strength** to about 40%: a softer smile. One undo takes the drag back.
3. Try **Frown**, **Surprise** (mouth opens) and **Eyes shut**.
4. Tap **Neutral**: the face relaxes and the slider greys out.
5. Pick a library pose: the expression stays.
6. Reload the page: the expression is still there.

## 16. Phase 7 report — speed and cleanup

### Done
- **Old wardrobe deleted.** The pre-engine clothing is gone: the nearest-vertex wardrobe (`src/character/wardrobe.ts`, 1.3k lines), its quantised-mesh helper (`dequantize.ts`), the 7 clothing and 8 hair GLBs plus their manifest (1.1 MB), the GLB builder and validator (`scripts/assets/build-wardrobe.ts`, `validate-wardrobe.ts`, the `validate:wardrobe` script and its CI step), and their tests. RipplePose's own glasses moved, unchanged, to `src/character/glasses.ts`; the cape stays in `clothing.ts`. 4,600 lines removed in total.
- **No other dead code left.** The joint-offset tables and the sculpt code were already gone with the engine (Phases 2–3); only stale comments mentioned them, now corrected. The clothing clearance hacks went with `wardrobe.ts`.
- **Docs:** `AGENTS.md` (validators, garments, the reference mannequin note) and `scripts/assets/README.md` rewritten for the current pipeline; old GLB rows removed from `CREDITS.md`.
- **Caching:** the engine already keeps decoded targets in memory (40 MB, least-recently-used), loads the neutral body's targets with the first load, and warms the targets each main slider needs one step either way. New: once a figure has an expression, the face units of every preset are warmed too, so switching between Smile, Frown, Surprise and Eyes shut never waits for a file (`EngineCore.prefetchNeighbours`; tested in `tests/golden/faces.test.ts`). All pack files are kept in Cache Storage under their own sha256, so a repeat visit and offline use load nothing from the network.

### Golden results (tolerances unchanged)
The whole golden suite passes after the cleanup (bodies, details, joints, clothes, poses, faces). The 6 body comparisons, re-rendered after the cleanup (`docs/images/makehuman-phase7/`, red = 0.1 mm):

| Body | Worst vertex | Tolerance |
| --- | --- | --- |
| Neutral | 0.0025 mm | 0.1 mm |
| Baby, min weight | 0.0344 mm | 0.1 mm |
| Child, max height | 0.0195 mm | 0.1 mm |
| Male, max height/muscle/weight | 0.0216 mm | 0.1 mm |
| Old female, max weight, min muscle | 0.0045 mm | 0.1 mm |
| Young female, max cup, min firmness, max weight | 0.0036 mm | 0.1 mm |

### Performance (Chromium, iPad emulation, local)
| | Result |
| --- | --- |
| Engine start | 134 ms |
| Engine time per body change | 1.5 ms median, 6.1 ms worst (101 runs while dragging every slider) |
| Main thread per change | 1.2 ms median, 5 ms worst |
| Garment refit per change | 0.4 ms median, 0.8 ms worst |
| Memory for decoded targets | 13.5 MB (164 targets) after dragging every slider; budget 40 MB |
| 10-minute soak (`SOAK=1`, chromium-ipad) | passed: GPU geometries, textures and shader programs flat at 8 / 9 / 15 from the first minute to the tenth, no console errors. CI repeats it on WebKit iPad on `main`. |

### Not done / honest gaps
- The numbers are from the emulated iPad in Chromium on a desktop machine; a real iPad is slower in absolute terms, and the WebKit soak runs in CI after the merge to `main`.

### iPad test list
1. **Wardrobe:** try several tops, bottoms, shoes and hair, plus the cape and glasses; all fit and follow poses.
2. **Pose → Controls → Expression:** after the first expression, switching between the others is immediate.
3. Use the app for several minutes (posing, sliders, clothes, undo): it stays smooth and nothing disappears.
