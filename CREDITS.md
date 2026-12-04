# Credits

## Licence of RipplePose itself

RipplePose is free software, released under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`, see `LICENSE`). The full source is public at https://github.com/sibunayy/RipplePose and the app links to it from Settings → About → Source & Licences.

- **Code ported from MPFB 2** (`makehumancommunity/mpfb2`, GPL-3.0-or-later, © MakeHuman Community) lives under `src/makehuman/` and `scripts/mh-pack/`. Every such file starts with a header naming the MPFB file(s) it was ported from.
- **MakeHuman 1.x, makehuman2 and makehuman.js** are AGPL-3.0. Their code is **not** copied or translated; they are read only to understand file formats.
- **Assets** (meshes, targets, rigs, weights, poses, clothes, hair) keep their own licences, listed below. The GPL covers RipplePose's code, not the artwork or the CC0 assets.
- Any CC-BY asset must be credited here and on an in-app credits screen before it ships.

| Asset | Source URL | Author | Licence | Used for |
| ----- | ---------- | ------ | ------- | -------- |
| Mannequin body: MakeHuman base mesh, macro targets and `game_engine` rig/weights (via MPFB 2.0.18) | http://static.makehumancommunity.org/mpfb.html (download: https://extensions.blender.org/add-ons/mpfb/) | MakeHuman Community (Joel Palmius et al.) | CC0 1.0 (assets); MPFB code is GPL-3.0-or-later, which RipplePose now shares (see top of file) | `public/models/mannequin.glb` and `mannequin.rig.json`, the posable body |
| Phase 3 scene assets: 22 procedural clay props and 8 procedural backdrops | — (built in-repo; no download) | RipplePose (original) | None — original in-repo procedural geometry, no external asset packs, zero third-party licence obligations | `src/scene/props.ts`, `src/scene/environments.ts` — swappable placeholders |
| Cat (`public/models/animal-cat.glb`) — LowPoly Animated Animals (Animal Pack Vol. 2) | https://opengameart.org/content/animated-animales-low-poly / https://quaternius.com/ | Quaternius | CC0 1.0 Universal | Posable Cat figure (807 tris, 20 bones, meshopt compressed, matte materials) |
| Bird / Eagle (`public/models/animal-bird.glb`) — LowPoly Animated Animals | https://quaternius.com/ | Quaternius | CC0 1.0 Universal | Posable Bird/Eagle figure (1,532 tris, 19 bones, meshopt compressed, matte materials) |
| Dog / Shiba Inu (`public/models/animal-dog.glb`) — Ultimate Animated Animal Pack | https://quaternius.com/packs/ultimateanimatedanimals.html | Quaternius | CC0 1.0 Universal | Posable Dog figure (1,950 tris, 31 bones, meshopt compressed, matte materials) |
| Horse (`public/models/animal-horse.glb`) — Ultimate Animated Animal Pack | https://quaternius.com/packs/ultimateanimatedanimals.html | Quaternius | CC0 1.0 Universal | Posable Horse figure (2,182 tris, 32 bones, meshopt compressed, matte materials) |
| Environment map `public/hdri/studio.hdr` — *Studio Small 09* | https://polyhaven.com/a/studio_small_09 | Sergej Majboroda | CC0 1.0 Universal | 256×128 RGBE environment map (studio lighting preset) |
| Environment map `public/hdri/golden.hdr` — *Table Mountain 2 (Pure Sky)* | https://polyhaven.com/a/table_mountain_2_puresky | Greg Zaal & Jarod Guest | CC0 1.0 Universal | 256×128 RGBE environment map (golden-hour lighting preset) |
| Environment map `public/hdri/overcast.hdr` — *Kloofendal Overcast (Pure Sky)* | https://polyhaven.com/a/kloofendal_overcast_puresky | Greg Zaal | CC0 1.0 Universal | 256×128 RGBE environment map (overcast lighting preset) |
| Environment map `public/hdri/moonlight.hdr` — *Kloppenheim 02 (Pure Sky)* | https://polyhaven.com/a/kloppenheim_02_puresky | Greg Zaal & Jarod Guest | CC0 1.0 Universal | 256×128 RGBE environment map (moonlight lighting preset) |
| Environment map `public/hdri/warm-room.hdr` — *Fireplace* | https://polyhaven.com/a/fireplace | Greg Zaal | CC0 1.0 Universal | 256×128 RGBE environment map (warm-room lighting preset) |
| Prop `public/models/props/sword.glb` — *Sword* | https://poly.pizza/m/9lLmH8Et4K (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Medieval sword prop (872 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/shield.glb` — *Shield* | https://poly.pizza/m/srN1KGAO7f (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Heater shield prop with rear straps (1,212 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/staff.glb` — *Staff* | https://poly.pizza/m/PnGRvO4Lwd (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Wooden wizard staff prop (220 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/bow.glb` — *Wooden Bow* | https://poly.pizza/m/QnpqjLSKFU (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Recurve archery bow prop (660 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/pistol.glb` — *Weapon Pack* (`weapon/pistol.glb`) | https://github.com/shorepine/kenney/blob/main/3d/weapon/pistol.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Pistol prop (348 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/cup.glb` — *Food Kit* (`food/cup.glb`) | https://github.com/shorepine/kenney/blob/main/3d/food/cup.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Coffee mug / cup prop (112 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/phone.glb` — *Phone* | https://poly.pizza/m/k2kgBepoMU (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Smartphone prop (224 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/book.glb` — *Book* | https://poly.pizza/m/LC0w7VI75u (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Closed hardcover book prop (332 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/bag.glb` — *Bag* | https://poly.pizza/m/Wq1JPPqHZS (https://quaternius.com/) | Quaternius | CC0 1.0 Universal | Satchel / handbag prop (1,232 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/umbrella.glb` — *City Kit - Commercial* (`city-commercial/detail-parasol-b.glb`, canopy + shaft) | https://github.com/shorepine/kenney/blob/main/3d/city-commercial/detail-parasol-b.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Open umbrella prop (64 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/chair.glb` — *Furniture Kit* (`furniture/chairCushion.glb`) | https://github.com/shorepine/kenney/blob/main/3d/furniture/chairCushion.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Studio / dining chair prop (190 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/table.glb` — *Furniture Kit* (`furniture/table.glb`) | https://github.com/shorepine/kenney/blob/main/3d/furniture/table.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Studio / dining table prop (110 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/stool.glb` — *Furniture Kit* (`furniture/stoolBar.glb`) | https://github.com/shorepine/kenney/blob/main/3d/furniture/stoolBar.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Studio stool prop (170 tris, meshopt compressed, matte studio clay) |
| Prop `public/models/props/bench.glb` — *Holiday Kit* (`holiday/bench.glb`) | https://github.com/shorepine/kenney/blob/main/3d/holiday/bench.glb (https://kenney.nl/) | Kenney | CC0 1.0 Universal | Park / studio bench prop (160 tris, meshopt compressed, matte studio clay) |

## MakeHuman wardrobe (Phase 4)

Clothes, shoes, hat and hair are MakeHuman community assets, fitted at runtime by the MPFB port (src/makehuman/proxy.ts). Built by `scripts/mh-clothes/build.ts` from the pinned packs in `scripts/mh-clothes/wardrobe.json` (sha256-checked); an item is used only if its pack listing and its own file both say CC0.

| Asset | Source | Author | Licence | Used as |
| --- | --- | --- | --- | --- |
| `public/models/wardrobe/tee.bin.gz` — `T-shirt_basic_tucked` (Shirts 01) | https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip | MRT | CC0 1.0 Universal | Casual Tee (top) |
| `public/models/wardrobe/sweater.bin.gz` — `Sweater_Fisherman` (Shirts 01) | https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip | MRT | CC0 1.0 Universal | Fisherman Sweater (top) |
| `public/models/wardrobe/jacket.bin.gz` — `Jacket_Tie_Pants` (Suits 01) | https://files.makehumancommunity.org/asset_packs/suits01/suits01_cc0.zip | MRT | CC0 1.0 Universal | Tailored Jacket (top) |
| `public/models/wardrobe/polo.bin.gz` — `Polo t-shirt` (Shirts 01) | https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip | namuhekam | CC0 1.0 Universal | Polo Shirt (top) |
| `public/models/wardrobe/tank.bin.gz` — `Tank_Keyhole_Neck` (Shirts 01) | https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip | MRT | CC0 1.0 Universal | Tank Top (top) |
| `public/models/wardrobe/shorts.bin.gz` — `jean_shorts` (Pants 01) | https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip | Cortu | CC0 1.0 Universal | Denim Shorts (bottom) |
| `public/models/wardrobe/pants.bin.gz` — `Pants_Wool` (Pants 01) | https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip | MRT | CC0 1.0 Universal | Tailored Pants (bottom) |
| `public/models/wardrobe/cargo.bin.gz` — `cargo_pants` (Pants 01) | https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip | Cortu | CC0 1.0 Universal | Cargo Pants (bottom) |
| `public/models/wardrobe/skirt.bin.gz` — `Skirt_Full_Long` (Skirts 01) | https://files.makehumancommunity.org/asset_packs/skirts01/skirts01_cc0.zip | MRT | CC0 1.0 Universal | Draped Skirt (bottom) |
| `public/models/wardrobe/tiered-skirt.bin.gz` — `Tier_Skirt` (Skirts 01) | https://files.makehumancommunity.org/asset_packs/skirts01/skirts01_cc0.zip | MRT | CC0 1.0 Universal | Tiered Skirt (bottom) |
| `public/models/wardrobe/dress-shoes.bin.gz` — `shoes01` (MakeHuman system assets) | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | MakeHuman Project | CC0 1.0 Universal | Dress Shoes (shoes) |
| `public/models/wardrobe/boots.bin.gz` — `shoes03` (MakeHuman system assets) | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | MakeHuman Project | CC0 1.0 Universal | Boots (shoes) |
| `public/models/wardrobe/sneakers.bin.gz` — `shoes06` (MakeHuman system assets) | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | MakeHuman Project | CC0 1.0 Universal | Sneakers (shoes) |
| `public/models/wardrobe/flats.bin.gz` — `Flats_ballet` (Shoes 01) | https://files.makehumancommunity.org/asset_packs/shoes01/shoes01_cc0.zip | MRT | CC0 1.0 Universal | Ballet Flats (shoes) |
| `public/models/wardrobe/hat.bin.gz` — `fedora` (MakeHuman system assets) | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | MakeHuman Project | CC0 1.0 Universal | Fedora Hat (hat) |
| `public/models/wardrobe/heroine-suit-1.bin.gz` + `.webp` — `culturalibre_heroine_suit_1` (Suits 05) | https://files.makehumancommunity.org/asset_packs/suits05/suits05_cc0.zip | culturalibre | CC0 1.0 Universal | Heroine Suit 1 (top) |
| `public/models/wardrobe/heroine-suit-1-black.bin.gz` + `.webp` — `culturalibre_heroine_suit_1 + black.png` (Suits 05 + Clothes Materials 01) | https://files.makehumancommunity.org/asset_packs/clothes_materials01/clothes_materials01_cc0.zip | culturalibre | CC0 1.0 Universal | Heroine Suit 1 black (top) |
| `public/models/wardrobe/heroine-suit-7.bin.gz` + `.webp` — `culturalibre_heroine_suit_7` (Suits 04) | https://files.makehumancommunity.org/asset_packs/suits04/suits04_cc-by.zip | culturalibre | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Heroine Suit 7 (top) |
| `public/models/wardrobe/heroine-suit-7-black.bin.gz` + `.webp` — `culturalibre_heroine_suit_7 + heroine_suit_7_black.png` (Suits 04 + Clothes Materials 01) | https://files.makehumancommunity.org/asset_packs/suits04/suits04_cc-by.zip | culturalibre (suit), culturalibre (colour, CC0) | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Heroine Suit 7 black (top) |
| `public/models/wardrobe/m-suit-01.bin.gz` + `.webp` — `mindfront_m_suit_01` (Suits 03) | https://files.makehumancommunity.org/asset_packs/suits03/suits03_cc-by.zip | Mindfront | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Suit M-01 (top) |
| `public/models/wardrobe/m-suit-01-black.bin.gz` + `.webp` — `mindfront_m_suit_01 + M_Suit_01_black.png` (Suits 03 + Clothes Materials 01) | https://files.makehumancommunity.org/asset_packs/suits03/suits03_cc-by.zip | Mindfront (suit), culturalibre (colour, CC0) | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Suit M-01 black (top) |
| `public/models/wardrobe/akm.bin.gz` + `.webp` — `jaldmic_akm_base` (Equipment 02) | https://files.makehumancommunity.org/asset_packs/equipment02/equipment02_cc-by.zip | JALdMIC | CC BY 4.0 (credit required; listed as CC-BY in its pack) | AKM Rifle (held) |
| `public/models/wardrobe/l1a1.bin.gz` + `.webp` — `jaldmic_l1a1` (Equipment 02) | https://files.makehumancommunity.org/asset_packs/equipment02/equipment02_cc-by.zip | JALdMIC | CC BY 4.0 (credit required; listed as CC-BY in its pack) | L1A1 Rifle (held) |
| `public/models/wardrobe/m1911.bin.gz` + `.webp` — `jaldmic_m1911a1` (Equipment 02) | https://files.makehumancommunity.org/asset_packs/equipment02/equipment02_cc-by.zip | JALdMIC | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Colt M1911A1 (held) |
| `public/models/wardrobe/bow.bin.gz` + `.webp` — `maciekg_short_bow` (Equipment 02) | https://files.makehumancommunity.org/asset_packs/equipment02/equipment02_cc-by.zip | MaciekG | CC BY 4.0 (credit required; listed as CC-BY in its pack) | Short Bow (held) |
| `public/models/wardrobe/long-straight.bin.gz` — `culturalibre_hair_01` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | culturalibre | CC0 per the pack listing; file header says AGPL3; pack listing says CC0 (owner-approved) | Long Straight (hair) |
| `public/models/wardrobe/side-braid.bin.gz` — `elvs_unkempt_french_braid` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | Elvaerwyn | CC0 per the pack listing; file header says AGPL3; pack listing says CC0 (owner-approved) | Side Braid (hair) |
| `public/models/wardrobe/anime-bob.bin.gz` — `learning_anime_hair` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | learning | CC0 per the pack listing; file header says AGPL3; pack listing says CC0 (owner-approved) | Anime Bob (hair) |
| `public/models/wardrobe/bob-cut.bin.gz` — `littleright_bobcut_hair` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | littleright | CC0 per the pack listing; file header says AGPL3; pack listing says CC0 (owner-approved) | Bob Cut (hair) |
| `public/models/wardrobe/long-tousled.bin.gz` — `o4saken_long01` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | punkduck | CC0 per the pack listing; file header says CC BY 4.0 (credit required); pack listing says CC0 (owner-approved) | Long Tousled (hair) |
| `public/models/wardrobe/short-messy.bin.gz` — `short_messy` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | Cortu | CC0 1.0 Universal | Short Messy (hair) |
| `public/models/wardrobe/straight-bangs.bin.gz` — `cortu_straight_bangs` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | Cortu | CC0 1.0 Universal | Bangs (hair) |
| `public/models/wardrobe/strawberry-cloud.bin.gz` — `cortu_strawberry_cloud_hair` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | Cortu | CC0 1.0 Universal | Curly (hair) |
| `public/models/wardrobe/short-wavy.bin.gz` — `culturalibre_hair_05` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | culturalibre | CC0 1.0 Universal | Short Wavy (hair) |
| `public/models/wardrobe/messy-layers.bin.gz` — `faydaen_hair_1` (Hair 01) | https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip | Faydaen | CC0 1.0 Universal | Layers (hair) |

## MakeHuman poses (Phase 5)

41 library poses converted from the MakeHuman community pose packs (BVH files): MPFB applies each BVH to its own default rig, and `scripts/mh-poses/build.ts` moves the result onto RipplePose's skeleton into `src/poses/catalog/makehuman.json`. Packs are pinned and sha256-checked in `scripts/mh-pack/sources.json`; the build refuses any pose its pack does not list as CC0.

| Pose (library name) | BVH | Source | Author | Licence |
| --- | --- | --- | --- | --- |
| Chair Twist (`mh-anrico-sitting02`, sitting) | `anrico_sitting02` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Anrico | CC0 1.0 Universal |
| Chair Casual Lean (`mh-anrico-sitting03`, sitting) | `anrico_sitting03` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Anrico | CC0 1.0 Universal |
| Chair Natural (`mh-anrico-sitting04`, sitting) | `anrico_sitting04` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Anrico | CC0 1.0 Universal |
| Chair Emotional (`mh-anrico-sitting07`, sitting) | `anrico_sitting07` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Anrico | CC0 1.0 Universal |
| Chair Relaxed (`mh-anrico-sitting10`, sitting) | `anrico_sitting10` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Anrico | CC0 1.0 Universal |
| Lotus (`mh-callharvey3d-lotus`, sitting) | `callharvey3d_lotus` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Chair Symmetrical (`mh-callharvey3d-sittingdefault`, sitting) | `callharvey3d_sittingdefault` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Floor Hug Knees (`mh-callharvey3d-sittingfloor2`, sitting) | `callharvey3d_sittingfloor2` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Floor Leg Stretch (`mh-callharvey3d-sittingfloorstretch2`, sitting) | `callharvey3d_sittingfloorstretch2` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Chair Legs Crossed (`mh-callharvey3d-sittinglegscrossed`, sitting) | `callharvey3d_sittinglegscrossed` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Chair Natural Asymmetric (`mh-callharvey3d-sittingnatural`, sitting) | `callharvey3d_sittingnatural` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Floor Regret (`mh-elvs-what-have-i-done`, sitting) | `elvs_what_have_i_done` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Armchair Elegant (`mh-milkman-sit-01a`, sitting) | `milkman_sit_01a` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | milkman | CC0 1.0 Universal |
| Swinging (`mh-milkman-swinging-01`, sitting) | `milkman_swinging_01` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | milkman | CC0 1.0 Universal |
| Armchair Wine Glass (`mh-mindfront-sitting-in-armchair-holding-wine-glass`, sitting) | `mindfront_sitting_in_armchair_holding_wine_glass` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | Mindfront | CC0 1.0 Universal |
| Chair Upright Hands (`mh-sweetan008-sitting-pose`, sitting) | `sweetan008_sitting-pose` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | sweetan008 | CC0 1.0 Universal |
| Ground Sit (`mh-wolgade-sit-on-ground-01`, sitting) | `wolgade_sit_on_ground_01` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | wolgade | CC0 1.0 Universal |
| Floor Relaxed (`mh-xhado84-sitting-floor-3`, sitting) | `xhado84_sitting_floor_3` (Poses 01) | https://files.makehumancommunity.org/asset_packs/poses01/poses01_cc0.zip | xhado84 | CC0 1.0 Universal |
| Archer Hero (`mh-callharvey3d-archer-hero`, action) | `callharvey3d_archer_hero` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Archer Square Stance (`mh-callharvey3d-archer-square-stance`, action) | `callharvey3d_archer_square_stance` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | callharvey3d | CC0 1.0 Universal |
| Floating (`mh-culturalibre-floating`, dynamic) | `culturalibre_floating` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | culturalibre | CC0 1.0 Universal |
| Gymnastics 1 (`mh-elvs-gymnastic-pose-1`, dynamic) | `elvs_gymnastic_pose_1` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Gymnastics 2 (`mh-elvs-gymnastic-pose-2`, dynamic) | `elvs_gymnastic_pose_2` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Push-up (`mh-elvs-pushups-1`, action) | `elvs_pushups_1` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Yoga Cobra (`mh-elvs-yoga-cobra-pose-1`, lying) | `elvs_yoga_cobra_pose_1` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Yoga Star (`mh-elvs-yoga-star-pose-1`, standing) | `elvs_yoga_star_pose_1` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Yoga Triangle (`mh-elvs-yoga-triangle-pose-1`, standing) | `elvs_yoga_triangle_pose_1` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Elvaerwyn | CC0 1.0 Universal |
| Snorkel Diver (`mh-gschabau-snorkel-diver-01`, dynamic) | `gschabau_snorkel_diver_01` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | gschabau | CC0 1.0 Universal |
| Cyclist Upright (`mh-henny-cyclist-2`, sitting) | `henny_cyclist_2` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Cyclist (`mh-henny-cyclist-normal`, sitting) | `henny_cyclist_normal` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Cyclist Tough (`mh-henny-cyclist-normal-tough`, sitting) | `henny_cyclist_normal_tough` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Cyclist Talking (`mh-henny-cyclist-talking`, sitting) | `henny_cyclist_talking` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Cyclist Waving (`mh-henny-cyclist-waving`, sitting) | `henny_cyclist_waving` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Race Cyclist (`mh-henny-pose-for-a-race-bicycle`, action) | `henny_pose_for_a_race_bicycle` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | Henny | CC0 1.0 Universal |
| Tennis Serve (`mh-joachip-tennis-serve`, action) | `joachip_tennis_serve` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | joachip | CC0 1.0 Universal |
| Cyclist Uphill (`mh-punkduck-cyclist01`, action) | `punkduck_cyclist01` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |
| Freestyle Swim (`mh-punkduck-freestyle01`, dynamic) | `punkduck_freestyle01` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |
| Snorkel Diver Fins (`mh-punkduck-snorkel-diver-02`, dynamic) | `punkduck_snorkel_diver_02` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |
| Tennis Forehand Volley (`mh-punkduck-tennis-forehand-volley`, action) | `punkduck_tennis_forehand_volley` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |
| Tennis Serve Wind-up (`mh-punkduck-tennis-serve-wind-up`, action) | `punkduck_tennis_serve_wind-up` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |
| Tennis Backhand (`mh-punkduck-tennis-two-handed-backhand`, action) | `punkduck_tennis_two-handed_backhand` (Poses 02) | https://files.makehumancommunity.org/asset_packs/poses02/poses02_cc0.zip | punkduck | CC0 1.0 Universal |

## MakeHuman face units (Phase 6)

| Asset | Source | Author | Licence | Used as |
| --- | --- | --- | --- | --- |
| 52 ARKit face-unit targets (`targets/faceunits/*.target`, Faceunits 01), packed into the MakeHuman data pack by `scripts/mh-pack/build.ts` | https://files.makehumancommunity.org/functional/faceunits01.zip (sha256 pinned in `scripts/mh-pack/sources.json`) | Mika Suominen | CC0 1.0 Universal (each unit listed as CC0 in the pack) | Facial expressions (Pose → Expression) |

The five expression presets (`src/makehuman/face.ts`) are RipplePose's own, GPL-3.0-or-later.
