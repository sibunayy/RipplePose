# Asset scripts

The built-in figure is no longer a pre-built GLB: since the MakeHuman port's Phase 2 the app
computes MakeHuman's body itself from the MakeHuman pack (`scripts/mh-pack/`, installed into
`public/mh` with `npm run mh:install`). See `docs/makehuman-port.md`.

| File | Role |
| ---- | ---- |
| `build-{animals,props,wardrobe}.ts` | Build the animal, prop and garment GLBs (need `SOURCE_DIR=<folder>`). |
| `validate-{animals,props,wardrobe}.ts` | Their contract checks (`npm run validate:*`, run in CI). |
| `reference/mannequin-v6.glb` | The pre-engine mannequin (MPFB 2.0.18 neutral body, CC0, game_engine rig). **Not shipped.** The legacy garments are fitted to it (`build-wardrobe.ts`, `validate-wardrobe.ts`) until Phase 4 replaces them, and the joint-limit / IK unit tests use its rest skeleton, which equals the engine's neutral skeleton (checked in `tests/unit/mannequinAsset.test.ts`: 0.0007 mm, 0.024°). |

The old mannequin builder (`build-mannequin.sh`, `build_mannequin.py`, `validate-mannequin.ts`)
was retired in Phase 2; it is in git history before that phase.
