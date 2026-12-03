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
- `npm run validate:mannequin` — asserts the mannequin asset contract
- `npm run validate:animals` — asserts all 4 CC0 animal GLB + rig.json contracts
- `node scripts/mh-pack/build.ts <work-dir> <out-dir>` — build the MakeHuman data packs from the pinned MPFB zip (`npm run mh:build -- …`); `npm run validate:mh-pack -- <out-dir>` checks them; `MH_PACK_DIR=<out-dir> npm test` also runs the packed-targets golden tests. See `scripts/mh-pack/README.md`.
- `scripts/mh-golden/make_golden.py` — regenerates the MPFB golden fixtures in `tests/golden/fixtures/` (needs `bpy`; manual CI workflow). See `scripts/mh-golden/README.md`.

CI runs in parallel: `check` (`validate:mannequin` → `typecheck` → `test` → `build`) → 4 parallel `e2e` matrix jobs (`chromium-desktop`, `chromium-ipad`, `webkit-ipad`, `webkit-iphone`) + `soak` on `main` → `deploy`.

## Gotchas
- The MakeHuman engine port is in progress: `docs/makehuman-port.md` is the plan + phase reports. Port MPFB exactly (cite file + lines); never guess. Tolerances in `tests/golden/lib.ts` must not be loosened.
- `scripts/assets/build-{wardrobe,animals,props}.ts` need `SOURCE_DIR=<folder>` (no machine-specific defaults).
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
- `applyBody` order matters (reset → `calculateInverses` rebind → stretch proportions → apply pose); rebind runs only when morph weights change, not per pose edit.

## Mannequin asset pipeline
- `public/models/mannequin.glb` + `mannequin.rig.json` are committed, deterministic MakeHuman/MPFB (CC0) outputs. Rebuild (rarely) via `scripts/assets/build-mannequin.sh <workdir-outside-repo>` — needs Python 3.13, `bpy==5.3.0`, MPFB 2.0.18 (details in `scripts/assets/README.md`).
- MPFB's code is GPL-3.0 but build-time only — never ship it. List every asset's source/licence in `CREDITS.md`.
- `npm run validate:mannequin` runs the validator `.ts` directly with Node (type-stripping, Node ≥22) — don't add TS-only runtime features to it.

## Conventions
- Touch targets ≥44×44px; transitions ≤200ms and off under `prefers-reduced-motion`; two-finger tap = undo, three-finger tap = redo; block Safari's own gestures inside the canvas.
- WebGL2 only. Mobile textures ≤2K. Quality presets (Low→Ultra) auto-pick per device; DPR drops while moving and restores when still.
