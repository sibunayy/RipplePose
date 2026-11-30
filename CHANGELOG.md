# Changelog

## Unreleased

- Scaffold Vite + React + TypeScript app with CI and GitHub Pages deploy.
- Add the CC0 MakeHuman mannequin (`public/models/mannequin.glb`): one closed, skinned body with smooth closed eyelids, 52 mapped VRM bones with full fingers, 8 body morphs (female, male, child, elderly, weight and muscle min/max) and joint offsets in `mannequin.rig.json`. Rebuild with `scripts/assets/build-mannequin.sh`; check with `npm run validate:mannequin`.
- Body sliders drive the mannequin: sex, age, weight and muscle blend the body morphs and move the joints with them; height, head size and the realistic/anime/chibi/heroic styles reshape proportions. New characters stand in a relaxed pose with arms at their sides.
- Install to the home screen and work offline: the app shell and the mannequin are precached, and a new version waits behind a "New version available — Reload" toast so a session never swaps mid-pose.
- Recover from a lost WebGL context without a reload (iOS can wipe it): a "Restoring view…" notice, then the canvas rebuilds from the scene; if the browser never restores it, a Reload button is offered.
- Pick render quality (low, medium, high, ultra) per device from its GL limits; the pixel ratio drops while the view moves. Contact shadows redraw only when the pose changes, and the key light's shadow is softer and fitted around the figure.
