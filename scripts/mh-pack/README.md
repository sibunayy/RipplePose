# MakeHuman data packs (`scripts/mh-pack`)

Turns MakeHuman's own data (CC0) into compact files for the in-browser engine. Pure Node, no Blender.
Everything is downloaded from **pinned URLs** (`sources.json`, sha256-checked) into a work folder
**outside the repo**; no machine-specific paths.

```sh
W=/tmp/ripplepose-mh                      # any folder outside the repo
node scripts/mh-pack/build.ts $W $W/pack  # downloads the pinned MPFB 2.0.18 zip if needed, then builds
node scripts/mh-pack/validate.ts $W/pack  # counts, index ranges, hashes, skin-weight sums
MH_PACK_DIR=$W/pack npm test              # also runs the packed-targets-vs-MPFB golden tests
```

`node scripts/mh-pack/fetch.ts <work> [maxPhase]` downloads the other pinned packs (poses, face units,
system assets) when a later phase needs them.

## What it writes

| File | Contents |
| --- | --- |
| `base.bin` | All 19,158 vertices (helpers + joint cubes), 18,486 quads, UVs, mirror table. MakeHuman space (Y up, decimetres), exactly as in `base.obj`. |
| `base.meta.json` | 144 vertex groups (inclusive index ranges), face groups, counts. |
| `targets/**.bin.gz` | One file per target (1,258). Sparse: `u16 vertex index` + `3 × i16 delta` with a per-target scale. Fetched on demand by the engine. |
| `macro.json`, `target.json` | MPFB's slider/modifier definitions, copied unchanged. |
| `rig.game_engine.json`, `weights.game_engine.bin` | The 53-bone rig (unchanged) and its skin weights. |
| `manifest.json` | Every file with size + sha256, source pin, quantisation error. |

Builds are byte-identical on every run (the CI job builds twice and diffs). The only lossy step is the
16-bit delta quantisation (worst error about 0.016 mm per target).

## Not built yet
Garments/hair (Phase 4), BVH poses (Phase 5), face units (Phase 6).
