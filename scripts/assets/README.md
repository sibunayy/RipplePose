# Asset scripts

The built-in figure is not a pre-built GLB: the app computes MakeHuman's body itself from the
MakeHuman pack (`scripts/mh-pack/`, installed into `public/mh` with `npm run mh:install`). Its
clothes, shoes, hat and hair are MakeHuman garments (`scripts/mh-clothes/`), its library poses
include MakeHuman's (`scripts/mh-poses/`) and its expressions are MakeHuman face units (in the
pack). See `docs/makehuman-port.md`.

| File | Role |
| ---- | ---- |
| `build-{animals,props}.ts` | Build the animal and prop GLBs (need `SOURCE_DIR=<folder>`). |
| `validate-{animals,props}.ts` | Their contract checks (`npm run validate:*`, run in CI). |
| `reference/mannequin-v6.glb` | The pre-engine mannequin (MPFB 2.0.18 neutral body, CC0, game_engine rig). **Not shipped.** The joint-limit / IK unit tests use its rest skeleton, which equals the engine's neutral skeleton (checked in `tests/unit/mannequinAsset.test.ts`: 0.0007 mm, 0.024°). |

Retired, in git history: the old mannequin builder (`build-mannequin.sh`, `build_mannequin.py`,
`validate-mannequin.ts`, Phase 2) and the old garment GLBs with their builder and validator
(`build-wardrobe.ts`, `validate-wardrobe.ts`, `public/models/{clothing,hair}`, Phase 7).
