# MakeHuman wardrobe (`scripts/mh-clothes`)

Builds the clothes, shoes, hat and hair in `public/models/wardrobe/` from MakeHuman's CC0 asset
packs. The app fits them to the body at runtime (`src/makehuman/proxy.ts`, a port of MPFB's
`clothesservice.py`).

```sh
W=/tmp/ripplepose-clothes                          # any folder outside the repo
npm run mh:clothes:fetch -- $W                     # pinned packs (wardrobe.json, sha256-checked) -> $W/assets
npm run mh:clothes:build -- $W/assets <mh-pack-dir> public/models/wardrobe
python3 -I scripts/mh-clothes/textures.py $W/assets public/models/wardrobe   # textures -> <id>.webp (needs Pillow)
```

`<mh-pack-dir>` is a built MakeHuman pack (see `scripts/mh-pack/README.md`); the build reads the
base mesh and the game_engine weights from it. Output is byte-identical between runs.

- `wardrobe.json` lists the packs (URL + sha256) and the items: id, slot, label, pack and `.mhclo`.
  `dropBelowY` drops parts of a garment that lie wholly below a height (the suit's trousers).
- **Licence gate:** an item is built only if its pack listing says the licence the pack is pinned under
  (CC0, or `"licence": "CC-BY"` in `wardrobe.json`). For CC0 packs the `.mhclo`'s own licence line (if any)
  must say CC0 too; MakeClothes writes "AGPL3" into every file it exports, so for the CC-BY packs the pack
  listing is the authority. Add every new item to `CREDITS.md` and to Settings → About → Source & Licences.
- Items with a `texture` keep the obj's UVs (vertices on a UV seam are copied after the obj's own vertices)
  and ship `<id>.webp`. `golden: false` keeps an item out of the MPFB fixtures (with a `goldenNote`).
- Each `<id>.bin.gz` ("MHG1", read by `src/makehuman/garment.ts`): fitting refs/weights/offsets and
  scale vertices, triangles, the body vertices the item hides, top-4 bone weights.
- Golden fixtures: `GOLDEN_CLOTHES=$W/assets make_golden.py` (see `scripts/mh-golden/README.md`);
  `tests/golden/clothes.test.ts` checks the files against them.
