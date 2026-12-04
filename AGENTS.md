# RipplePose — Agent Guide

Browser-based 3D posing studio (Vite + React + React Three Fiber + Three.js + Zustand). Built iPad/iPhone-Safari-first. The owner is a non-coding graphic designer: explain everything in plain English, no jargon.

## Read first
- `SPEC.md` — the product brief and source of truth for *what* to build.
- `PLAN.md` — roadmap and the big decisions (touch-first input, VRM bone names, parametric mannequin, no WebGPU).
- `docs/superpowers/plans/` — step-by-step build plan for the current phase (checkbox tasks).
- Build one phase at a time. After each, update `CHANGELOG.md` in plain English and give the owner the test URL (https://sibunayy.github.io/RipplePose/); wait for their OK before the next phase.

## Commands
- `npm run dev` — Vite dev server
- `npm run typecheck` — `tsc --noEmit`
- `npm test` — Vitest unit tests, single run
- `npm run e2e` — Playwright; its webServer auto-runs `build` + `preview --port 4173`
- `npm run build` — production build to `dist/`
- `npm run validate:animals` / `validate:props` — assert the CC0 animal and prop GLB contracts
- `node scripts/mh-pack/build.ts <work-dir> <out-dir>` — build the MakeHuman data packs from the pinned MPFB zip (`npm run mh:build -- …`); `npm run validate:mh-pack -- <out-dir>` checks them; `MH_PACK_DIR=<out-dir> npm test` also runs the engine golden tests and the mannequin tests. See `scripts/mh-pack/README.md`.
- `npm run mh:install -- <pack-dir> public/mh` — install a built pack into the app. **The app has no figure without it** (`public/mh/` is gitignored); `dev`, `build` and `e2e` all need it.
- `npm run mh:clothes:fetch -- <work-dir>` then `npm run mh:clothes:build -- <work-dir>/assets <pack-dir> public/models/wardrobe` — rebuild the MakeHuman wardrobe (committed). See `scripts/mh-clothes/README.md`.
- `npm run mh:poses:build -- <golden-poses-dir> <unzipped-packs-dir> <pack-dir>` — rebuild the 41 MakeHuman library poses (`src/poses/catalog/makehuman.json`, committed) from MPFB's own result. See `scripts/mh-poses/README.md`.
- `scripts/mh-golden/make_golden.py` — regenerates the MPFB golden fixtures in `tests/golden/fixtures/` (needs `bpy`; manual CI workflow). See `scripts/mh-golden/README.md`.

CI runs in parallel: `check` (animal/prop validators → build + install the MakeHuman pack → `typecheck` → `test` → `build`) → 4 parallel `e2e` matrix jobs (`chromium-desktop`, `chromium-ipad`, `webkit-ipad`, `webkit-iphone`) + `soak` on `main` → `deploy`.

## Gotchas
- The MakeHuman engine port is in progress: `docs/makehuman-port.md` is the plan + phase reports. Port MPFB exactly (cite file + lines); never guess. Tolerances in `tests/golden/lib.ts` must not be loosened.
- `scripts/assets/build-{animals,props}.ts` need `SOURCE_DIR=<folder>` (no machine-specific defaults).
- The app lives at the `/RipplePose/` subpath: Vite `base`, PWA `scope`, and `start_url` must all stay in sync. Local URL is `http://localhost:4173/RipplePose/`.
- Version pins are load-bearing: `react`/`react-dom` `~19.3.1` (R3F 9.8 peer range is `>=19 <19.4`); `three`/`@types/three` `~0.187.0`; `@playwright/test` exactly `1.63.0` to match the CI container `mcr.microsoft.com/playwright:v1.63.0-noble`.
- Playwright Chromium is installed locally (`npm run e2e` runs Desktop + iPad Chromium locally; run a single spec with `npx playwright test tests/e2e/<file>.spec.ts --trace off`).
- Local `npm run e2e` runs only Chromium desktop + iPad projects. The WebKit (Safari-engine) iPad/iPhone projects run only when `CI` is set.
- e2e blocks service workers (`serviceWorkers: 'block'`) so `page.route` works; only `pwa.spec.ts` opts in.
- `window.__ripple` test hooks are installed only under `import.meta.env.DEV` or a `?e2e` URL param; e2e tests drive the app through them.
- Commits never name an AI model; use Conventional Commits (`feat:`, `chore:`, `docs:`).

## Architecture
- `SceneDoc` (plain JSON) in the Zustand store (`src/store/sceneStore.ts`) is the single source of truth. Three.js objects are views derived from it — a lost WebGL context rebuilds from the store.
- Edits are immer recipes recorded as patches in a transaction-based history (`src/store/history.ts`, 500-step cap). A drag = `beginEdit` → `edit` → `commitEdit` (one undo step); `cancelEdit` restores and records nothing. `setCamera` autosaves but creates no history entry.
- Bone names are VRM 1.0 humanoid names (`src/rig/humanBones.ts`), keeping poses portable to future VRM/Mixamo imports.
- All canvas gestures go through the pure `gestureArbiter` (`src/input/gestureArbiter.ts`), which turns Pointer Events into intents. Extend the arbiter; don't hand-roll gesture handling in components.
- Autosave (`src/persist/autosave.ts`): IndexedDB key `ripplepose:autosave:v1`, 800ms debounce, flush on `visibilitychange`/`pagehide`. A corrupt save is kept under `ripplepose:autosave:corrupt:<epoch>` and the app starts fresh — never open to a blank screen.
- The figure is MakeHuman's body from the engine port (`src/makehuman/`), computed in a Web Worker (`engine.worker.ts`, driven by `client.ts`: at most one run per frame, superseded requests dropped). `?perf` shows the engine's numbers.
- Expressions (`src/makehuman/face.ts`) are MakeHuman face units added by the engine *after* the joints are fitted; they are part of the shape key, never of the pose.
- `applyBody` order matters (reset → bake engine shape + style proportions → `calculateInverses` rebind → apply pose); rebind runs only when the engine shape or the proportions change, never per pose edit. Posing is rotation-only.

## Mannequin asset pipeline
- The figure comes from the MakeHuman pack (see Commands), built from the pinned MPFB 2.0.18 zip (CC0 assets). Body schema v7 = MakeHuman macro sliders + detail modifiers; v6 saves migrate in `src/doc/bodyMigration.ts`.
- `scripts/assets/reference/mannequin-v6.glb` is the pre-engine mannequin, kept only for the joint-limit/IK tests (same rest skeleton). Never ship or load it in the app.
- Garments are MakeHuman's (`src/character/mhWardrobe.ts`, fitted by `src/makehuman/proxy.ts`); only the cape (`clothing.ts`) and glasses (`glasses.ts`) are RipplePose's own.
- MPFB's code is GPL-3.0 and RipplePose is GPL-3.0-or-later; ported files cite MPFB file + lines. List every asset's source/licence in `CREDITS.md`.

## Conventions
- Touch targets ≥44×44px; transitions ≤200ms and off under `prefers-reduced-motion`; two-finger tap = undo, three-finger tap = redo; block Safari's own gestures inside the canvas.
- WebGL2 only. Mobile textures ≤2K. Quality presets (Low→Ultra) auto-pick per device; DPR drops while moving and restores when still.
