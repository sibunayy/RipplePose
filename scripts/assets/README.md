# Mannequin asset pipeline

Builds `public/models/mannequin.glb` and `public/models/mannequin.rig.json` from the
MakeHuman base mesh and `game_engine` rig shipped inside the MPFB 2.0.18 Blender extension.
The source assets (base mesh, macro targets, rig, weights) are CC0. MPFB's code is GPL-3.0;
it is only run at build time and none of it ships in the app.

## Files

| File | Role |
| ---- | ---- |
| `build-mannequin.sh` | One-shot rebuild: venv + `bpy`, download + checksum MPFB, build, compress and validate in a temp dir, then move both outputs into `public/models`. |
| `build_mannequin.py` | Runs inside PyPI `bpy`. Makes the neutral human and the 8 morph states, removes helper geometry, writes shape keys and `jointOffsets`, exports an uncompressed GLB. |
| `validate-mannequin.ts` | Contract check (`npm run validate:mannequin`). |

## Pinned inputs

| Input | Version | Source |
| ----- | ------- | ------ |
| Python | 3.13 | system |
| `bpy` (Blender as a module) | 5.3.0 | PyPI: `pip install bpy==5.3.0` |
| MPFB extension | 2.0.18, sha256 `c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad` | https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min=4.2.0 |
| `@gltf-transform/cli` | 4.5.x (devDependency) | npm |
| Node | 22.23 (type stripping runs the validator) | |

The MPFB zip already contains the base mesh, targets, rigs and weights; no separate
MakeHuman system-asset pack is needed.

## Rebuild

From the repo root, with `npm ci` done, and a work directory **outside** the repo (it receives
the venv, the download and an isolated Blender user directory):

```sh
scripts/assets/build-mannequin.sh /tmp/ripplepose-mannequin
```

That is equivalent to:

```sh
W=/tmp/ripplepose-mannequin
mkdir -p $W/download $W/blender-user $W/out
python3 -m venv $W/venv && $W/venv/bin/pip install bpy==5.3.0
curl -fsSL -o $W/download/add-on-mpfb-v2.0.18.zip '<MPFB URL above>'
echo "c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad  $W/download/add-on-mpfb-v2.0.18.zip" | sha256sum -c -
BLENDER_USER_RESOURCES=$W/blender-user $W/venv/bin/python -I scripts/assets/build_mannequin.py \
  $W/download/add-on-mpfb-v2.0.18.zip $W/out/mannequin.raw.glb $W/out/mannequin.rig.json
npx gltf-transform meshopt $W/out/mannequin.raw.glb $W/out/mannequin.glb --level high
node scripts/assets/validate-mannequin.ts $W/out/mannequin.glb $W/out/mannequin.rig.json
mv $W/out/mannequin.glb $W/out/mannequin.rig.json public/models/
```

The build is deterministic: rebuilding gives byte-identical outputs
(`mannequin.glb` sha256 `5d05c382…bdcd`, `mannequin.rig.json` sha256 `62dee942…1451`).

## What the build does

1. Installs MPFB into the isolated `BLENDER_USER_RESOURCES` dir and enables it.
2. Neutral macro: gender 0.5, age 0.5, muscle 0.5, weight 0.5, proportions 0.5, height 0.5,
   cupsize 0.5, firmness 0.5, race 1/3 each. Each morph state changes one macro:
   `female` gender 0, `male` gender 1, `child` age 0.1313 (about 8 years), `elderly` age 1,
   `weightMin`/`weightMax` weight 0/1, `muscleMin`/`muscleMax` muscle 0/1.
3. For every state it creates a fresh human (`HumanService.create_human`, feet on the ground,
   scale 0.1 so units are metres) and fits the `game_engine` rig to it
   (`HumanService.add_builtin_rig`). It records the body vertex positions and bone heads.
4. On the neutral human it bakes the macro shape into the mesh, deletes every vertex
   outside the `body` vertex group (eyes, eyelashes, teeth, tongue, tights, skirt, hair,
   joint cubes, ground helper). Without eyeballs the eye sockets are deep dark cavities, so
   it also removes the socket faces (body faces within 1.4x the helper eyeball radius of
   its centre, facing it) and closes each 36-vertex lid rim with a gently domed cap
   (3 inner rings + centre, rising 0.22x the rim radius) that reads as a closed eyelid.
   Cap vertices are rebuilt from each morph state's own rim and eyeball, so the vertex
   order is identical in every state; they take the averaged skin weights of their rim.
   The result is a closed surface. The script then keeps only bone vertex groups, adds one shape key per
   morph state, shades smooth, sets one plain material, and exports the GLB (Y-up,
   skinned, morph positions and normals, no textures or UVs).
5. `jointOffsets[morph][bone]` is the bone-head delta, morph state minus neutral, in glTF
   bind space (metres, Y-up). Deltas under 1e-5 m are omitted.

## Output contract

`mannequin.rig.json`: `{ version: 1, bones: Record<HumanBone, nodeName>, morphs: MorphName[], jointOffsets }`.

- All 52 `HUMAN_BONES` are mapped, including `upperChest` (spine_03) and toes (ball_l/r).
  VRM `ThumbMetacarpal/Proximal/Distal` map to `thumb_01/02/03`.
- The extra `Root` joint (parent of `pelvis`, at the origin) is in the skin but not mapped.
- The GLB uses `EXT_meshopt_compression` and `KHR_mesh_quantization`. The
  dequantization transform is folded into the skin's inverse bind matrices, so raw
  `POSITION` and morph values are not in metres. Skinning at the bind pose gives metres.
  Joint node transforms are unchanged and in metres.
- The rest pose is MakeHuman's default A-pose (arms about 45 degrees down).
