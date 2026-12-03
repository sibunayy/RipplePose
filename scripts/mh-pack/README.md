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

## Installing a pack into the app

The app has no figure without an installed pack (`public/mh/` is gitignored):

```sh
npm run mh:install -- $W/pack public/mh
```

`install.ts` writes what the engine worker loads: `base.bin.gz`, `weights.game_engine.bin.gz`,
`base.meta.json`, `rig.game_engine.json`, `target.json`, `targets/**` and a runtime `manifest.json`
(`packId`, sha256 per file, and `precache`: the base files plus MPFB's default body's targets,
about 1.7 MB gzipped). The PWA service worker precaches the `precache` list with the app shell; the
worker fetches every other target on demand (`?v=<sha>`, cache-first) and keeps it in Cache Storage
(`ripplepose-mh-<packId>`), so bodies used once keep working offline. CI builds the pack, installs it
before `build`, and hands it to the e2e jobs as the `mh-pack` artifact.

## Not built yet
Garments/hair (Phase 4), BVH poses (Phase 5), face units (Phase 6).
