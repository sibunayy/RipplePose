#!/usr/bin/env bash
# Rebuild public/models/mannequin.glb + mannequin.rig.json from the MPFB 2.0.18 extension.
# See scripts/assets/README.md. Usage (from the repo root):
#   scripts/assets/build-mannequin.sh <work-dir>
# <work-dir> must be outside the repo; it receives the venv, the download and Blender's user dir.
set -euo pipefail

WORK="$(realpath -m "${1:?usage: build-mannequin.sh <work-dir>}")"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
MPFB_URL='https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min=4.2.0'
MPFB_SHA256='c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad'

mkdir -p "$WORK/download" "$WORK/blender-user" "$WORK/out"

if [ ! -x "$WORK/venv/bin/python" ]; then
  python3 -m venv "$WORK/venv"
  "$WORK/venv/bin/pip" install 'bpy==5.3.0'
fi

ZIP="$WORK/download/add-on-mpfb-v2.0.18.zip"
[ -f "$ZIP" ] || curl -fsSL -o "$ZIP" "$MPFB_URL"
echo "$MPFB_SHA256  $ZIP" | sha256sum -c -

cd "$REPO"
# Build into a fresh temp dir; public/models is only touched once everything validated.
TMP="$(mktemp -d "$WORK/out/build.XXXXXX")"
BLENDER_USER_RESOURCES="$WORK/blender-user" "$WORK/venv/bin/python" -I scripts/assets/build_mannequin.py \
  "$ZIP" "$TMP/mannequin.raw.glb" "$TMP/mannequin.rig.json"
npx gltf-transform meshopt "$TMP/mannequin.raw.glb" "$TMP/mannequin.glb" --level high
node scripts/assets/validate-mannequin.ts "$TMP/mannequin.glb" "$TMP/mannequin.rig.json"
mkdir -p public/models
mv "$TMP/mannequin.glb" "$TMP/mannequin.rig.json" public/models/
rm -rf "$TMP"
echo "updated public/models/mannequin.glb and mannequin.rig.json"
