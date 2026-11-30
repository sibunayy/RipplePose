# Changelog

## Unreleased

- Scaffold Vite + React + TypeScript app with CI and GitHub Pages deploy.
- Add the CC0 MakeHuman mannequin (`public/models/mannequin.glb`): one closed, skinned body with smooth closed eyelids, 52 mapped VRM bones with full fingers, 8 body morphs (female, male, child, elderly, weight and muscle min/max) and joint offsets in `mannequin.rig.json`. Rebuild with `scripts/assets/build-mannequin.sh`; check with `npm run validate:mannequin`.
- Body sliders drive the mannequin: sex, age, weight and muscle blend the body morphs and move the joints with them; height, head size and the realistic/anime/chibi/heroic styles reshape proportions. New characters stand in a relaxed pose with arms at their sides.
