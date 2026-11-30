# Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an installable PWA at https://sibunayy.github.io/RipplePose/ where you can orbit a parametric clay mannequin with touch, Pencil or mouse, tap a joint and rotate it, change body sliders, undo/redo, and find your work again after closing the app.

**Architecture:** A plain-JSON `SceneDoc` held in a Zustand store is the single source of truth. Every edit is an immer recipe recorded as patches in a transaction-based history, and autosave writes the doc to IndexedDB. Three.js objects are views derived from the doc, so a lost WebGL context is rebuilt from the store. A pure `gestureArbiter` turns Pointer Events into intents (orbit, pan/zoom, select, drag-handle, undo, redo, context menu). It drives `camera-controls` programmatically and owns every gesture on the canvas.

**Tech Stack:** Vite 8.4, TypeScript 7.0, React 19.3, three 0.187, @react-three/fiber 9.8, @react-three/drei 10.7, zustand 5.1, immer 11.2, camera-controls 3.1, idb-keyval 6.3, vite-plugin-pwa 2.0, Vitest 5.1, @playwright/test 1.63.0. The asset pipeline uses Python 3.13 with `bpy` 5.x and MPFB 2.0.18.

**Spec:** `SPEC.md` (product brief) and `PLAN.md` (roadmap and decisions). Read both.

## Global Constraints

- Phase 1 scope (SPEC "Build phases" 1): project setup, PWA, viewport, camera controls (touch + mouse), the mannequin, basic select/rotate joints, undo/redo, autosave, and a test URL.
- Version pins:
  - `react`/`react-dom` `~19.3.1`, because the R3F 9.8 peer range is `>=19 <19.4`.
  - `three` and `@types/three` `~0.187.0`.
  - `@playwright/test` exactly `1.63.0`, to match the container's preinstalled Chromium. Never run `playwright install` locally.
- WebGL2 renderer only. No WebGPU in this phase.
- Vite `base: '/RipplePose/'`, and the PWA `scope` and `start_url` are both `/RipplePose/`.
- Use Pointer Events everywhere. Treat `pointerType` `pen`, `touch` and `mouse` differently.
- Every touch target is ≥ **44×44 CSS px**. Transitions are ≤ **200ms** and are disabled under `prefers-reduced-motion`.
- Block inside the app: page pinch-zoom, double-tap zoom, rubber-band scroll, text selection and the callout menu. Respect `env(safe-area-inset-*)`.
- Two-finger tap = undo, three-finger tap = redo.
- Desktop: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, F frames the selection, Esc deselects, R selects the rotate tool.
- CC0 assets only, each with a row in `CREDITS.md`.
- Mobile textures ≤ 2K. The mannequin uses no textures (flat clay material).
- History depth is 500 transactions.
- Canonical bone names are the VRM 1.0 humanoid names (`hips`, `spine`, `chest`, `upperChest`, `neck`, `head`, `leftShoulder`, `leftUpperArm`, `leftLowerArm`, `leftHand`, the finger bones from `leftThumbMetacarpal` to `leftLittleDistal`, `leftUpperLeg`, `leftLowerLeg`, `leftFoot`, `leftToes`, and the `right*` mirrors).
- Every phase is done when it works in Safari on iPad and iPhone, Chrome/Edge on Windows, and Safari/Chrome on Mac, with no console errors.
- Commits never name an AI model.

## Review Focus

1. **A gesture that changes shape mid-way.** One finger orbits, then a second finger lands. The pinch takes over smoothly, no orbit jump, no undo entry. Covered in Task 6 by `orbit upgrades to panZoom when second touch lands`.
2. **Interrupted joint drag.** A `pointercancel` arrives mid-rotation (system gesture, Control Center, palm). The joint returns to its pre-drag rotation and no history entry is created. Covered in Task 7 by `cancelled rotate drag restores rotation and records nothing`.
3. **Palm on the glass while using the Pencil.** Touch pointers are ignored while any `pen` pointer is down, so no stray orbit or undo. Covered in Task 6 by `touches are ignored while a pen is down`.
4. **App killed or reopened with a bad save.** iPadOS evicts the tab, or the save is corrupt or from a future schema. Reopening restores the last committed pose, or keeps the bad blob under a backup key and starts fresh with a notice, and never shows a blank screen. Covered in Task 3 by `corrupt autosave is backed up and app starts fresh` and `pagehide flushes pending save`.
5. **WebGL context lost** (memory pressure or backgrounding). The scene comes back on `webglcontextrestored` with the same pose and camera, without a reload. Covered in Task 9 by `scene survives forced context loss`.

---

## File Structure

```
index.html, vite.config.ts, tsconfig.json, playwright.config.ts, package.json
.github/workflows/ci.yml        build + unit + e2e (chromium & webkit) + deploy main → Pages
CREDITS.md, CHANGELOG.md
scripts/assets/build_mannequin.py      bpy + MPFB → public/models/mannequin.glb + .rig.json
scripts/assets/validate-mannequin.mjs  asserts the asset contract (Task 4)
public/models/                         committed pipeline outputs
src/main.tsx, src/App.tsx
src/doc/types.ts        SceneDoc, CharacterObject, BodyParams, Vec3, Quat
src/doc/defaults.ts     createDefaultDoc, DEFAULT_BODY, RELAXED_POSE
src/doc/schema.ts       parseSceneDoc + migrations
src/rig/humanBones.ts   HUMAN_BONES, HUMAN_PARENT, MIRROR
src/store/history.ts    pure patch history
src/store/sceneStore.ts zustand store: doc, history, selection, tool
src/persist/autosave.ts IndexedDB autosave
src/character/bodyParams.ts  sliders → morph weights + proportions (pure)
src/character/applyBody.ts   rebind + proportions + pose onto a THREE.Skeleton
src/character/Mannequin.tsx
src/input/gestureArbiter.ts  pure gesture state machine
src/input/useCanvasInput.ts  DOM wiring + Safari gesture blocking
src/viewport/Viewport.tsx, cameraRig.ts, pickJoint.ts, JointHandles.tsx,
             gizmoMath.ts, RotateGizmo.tsx
src/ui/tokens.css, AppShell.tsx, ToolRail.tsx, BodyPanel.tsx, BottomSheet.tsx, Toast.tsx
src/platform/contextLoss.ts, quality.ts
src/testHooks.ts        window.__ripple (only when import.meta.env.DEV or ?e2e)
tests/unit/*.test.ts, tests/e2e/*.spec.ts, tests/e2e/helpers/pointers.ts
```

---

### Task 1: Scaffold, CI and live URL

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `playwright.config.ts`, `.github/workflows/ci.yml`, `CREDITS.md`, `CHANGELOG.md`, `tests/e2e/smoke.spec.ts`, `.gitignore`

**Interfaces:**
- Produces:
  - npm scripts `dev`, `build`, `preview`, `test` (vitest run), `e2e` (playwright test --trace off) and `typecheck` (tsc --noEmit).
  - `<div id="root">` renders `<App/>`.

- [ ] **Step 1: Write the failing smoke test**

```ts
// tests/e2e/smoke.spec.ts
test('app boots without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?e2e');
  await expect(page.getByTestId('app-shell')).toBeVisible();
  expect(errors).toEqual([]);
});
```

- [ ] **Step 2: Run `npm run e2e`.** Expected: FAIL (no app).
- [ ] **Step 3: Scaffold the app.**
  - Vite React-TS with `base: '/RipplePose/'`. `App` renders `<main data-testid="app-shell">`.
  - Playwright `webServer` runs `npm run build && npm run preview -- --port 4173`, with `baseURL` `http://localhost:4173/RipplePose/`.
  - Projects:
    - `chromium-desktop`.
    - `chromium-ipad`: `devices['iPad Pro 11']` viewport with `hasTouch: true`, `isMobile: true`, on the Chromium engine.
    - `webkit-ipad` (`devices['iPad Pro 11']`) and `webkit-iphone` (`devices['iPhone 13']`). These two are enabled only when `process.env.CI`.
  - CI on push and PR:
    - `npm ci`, `typecheck`, `test`, then `npx playwright install --with-deps chromium webkit`, then `e2e`.
    - On push to `main`, also `actions/upload-pages-artifact` (`dist/`) and `actions/deploy-pages`, with permissions `pages: write` and `id-token: write`.
  - `CREDITS.md` gets a table header: Asset | Source URL | Author | Licence | Used for.
- [ ] **Step 4: Run `npm run e2e`.** Expected: PASS on `chromium-desktop` and `chromium-ipad`.
- [ ] **Step 5: Commit** `chore: scaffold Vite React app with CI and Pages deploy`.

### Task 2: Scene document, store and undo history

**Files:**
- Create: `src/doc/types.ts`, `src/doc/defaults.ts`, `src/rig/humanBones.ts`, `src/store/history.ts`, `src/store/sceneStore.ts`
- Test: `tests/unit/history.test.ts`, `tests/unit/humanBones.test.ts`

**Interfaces:**
- Produces:
  - `type Vec3 = [number, number, number]; type Quat = [number, number, number, number]` (x, y, z, w).
  - `type HumanBone` (a union of the VRM names), `HUMAN_BONES: readonly HumanBone[]`, `HUMAN_PARENT: Record<HumanBone, HumanBone | null>` and `MIRROR: Record<HumanBone, HumanBone>`.
  - `interface BodyParams { sex: number /*0 female…1 male*/; age: number /*0 child(8y)…0.4 adult(25y)…1 elderly(80y)*/; weight: number /*-1…1*/; muscle: number /*-1…1*/; height: number /*-1…1 → ±15%*/; headSize: number /*-1…1 → ×0.85…×1.25*/; style: 'realistic'|'anime'|'chibi'|'heroic'; styleAmount: number /*0…1*/ }`
  - `interface CharacterObject { kind: 'character'; id: string; name: string; position: Vec3; rotationY: number; body: BodyParams; pose: Partial<Record<HumanBone, Quat>> }`. `pose` stores local rotations relative to the bind pose. A missing bone means identity.
  - `interface CameraState { position: Vec3; target: Vec3; fovDeg: number }`
  - `interface SceneDoc { schemaVersion: 1; objects: Record<string, CharacterObject>; order: string[]; camera: CameraState }`
  - `createDefaultDoc(): SceneDoc` returns one character `'char-1'` with `DEFAULT_BODY` (sex 0.5, age 0.4, weight 0, muscle 0, height 0, headSize 0, style 'realistic', styleAmount 0) and `RELAXED_POSE` (arms down about 75° from the T/A rest).
  - History: `createHistory(limit = 500)` returns `{ apply(doc, recipe): SceneDoc; begin(doc): void; commit(label: string): void; cancel(): SceneDoc | null; undo(doc): SceneDoc | null; redo(doc): SceneDoc | null; canUndo(): boolean; canRedo(): boolean }`. It uses immer `produceWithPatches` with `enablePatches()`. Outside a transaction, `apply` records one entry. Inside one, patches accumulate and `commit` stores them as a single entry; an empty transaction stores nothing. `cancel` returns the doc as it was at `begin`.
  - Store: `useScene` (zustand) with state `{ doc, selection: { objectId: string; bone: HumanBone } | null, tool: 'select' | 'rotate', revision: number }` and actions `edit(recipe)`, `beginEdit()`, `commitEdit(label)`, `cancelEdit()`, `undo()`, `redo()`, `select(sel)`, `setTool(t)`, `replaceDoc(doc)`. `revision` increments on every doc change; autosave watches it.

- [ ] **Step 1: Write failing tests.**
  - `apply outside transaction records one undo step`
  - `begin + 30 applies + commit = one undo step`
  - `empty transaction records nothing`
  - `cancel restores doc at begin`
  - `history drops oldest beyond 500`
  - `new edit after undo clears redo`
  - `MIRROR is an involution and maps left*↔right*`, which checks `MIRROR[MIRROR[b]] === b` for every bone and `MIRROR.leftHand === 'rightHand'`.
  - `HUMAN_PARENT forms a tree rooted at hips`
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement the files listed under Interfaces.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: scene document, VRM bone map and transactional undo history`.

### Task 3: Autosave and schema safety

**Files:**
- Create: `src/doc/schema.ts`, `src/persist/autosave.ts`, `src/ui/Toast.tsx`
- Test: `tests/unit/schema.test.ts`, `tests/unit/autosave.test.ts` (with `fake-indexeddb/auto`), `tests/e2e/autosave.spec.ts`

**Interfaces:**
- Consumes: `SceneDoc`, `useScene` (Task 2).
- Produces:
  - `parseSceneDoc(raw: unknown): { ok: true; doc: SceneDoc; migrated: boolean } | { ok: false; reason: string }`. It runs `MIGRATIONS: Record<number, (d: any) => any>` up to `CURRENT_SCHEMA = 1` and rejects a `schemaVersion` higher than current. Validation is hand-written (no zod), and NaN or out-of-range slider values are clamped.
  - `startAutosave(store): { flush(): Promise<void>; stop(): void }`. It writes key `ripplepose:autosave:v1` 800ms after the last `revision` change. It flushes on `visibilitychange` (hidden) and `pagehide`. After the first commit it calls `navigator.storage.persist()` once if `persisted()` is false.
  - `loadAutosave(): Promise<{ doc: SceneDoc; notice?: string }>`. When nothing is saved it returns `createDefaultDoc()`. On a parse failure it copies the raw value to `ripplepose:autosave:corrupt:<epochMs>` and returns the default doc with notice "Couldn't open your last session — a backup was kept."

- [ ] **Step 1: Write failing tests.**
  - `round-trips default doc`
  - `rejects future schemaVersion`
  - `clamps out-of-range body params`
  - `corrupt autosave is backed up and app starts fresh`
  - `pagehide flushes pending save`: edit, dispatch `pagehide` immediately, and assert the stored doc equals the store doc.
  - e2e `pose survives reload`: rotate a joint via `window.__ripple.rotateBone('char-1', 'leftUpperArm', quat)`, reload, and assert the same quat within 1e-6.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement**, using `idb-keyval` `get`/`set`. Also create `src/testHooks.ts`, which exposes `window.__ripple = { getDoc, rotateBone, select, undo, redo, getCameraState }` only when `import.meta.env.DEV` or the URL has `e2e`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: debounced IndexedDB autosave with schema migration and corrupt-save backup`.

### Task 4: Mannequin asset pipeline (spike first, fallback ready)

**Files:**
- Create: `scripts/assets/build_mannequin.py`, `scripts/assets/validate-mannequin.mjs`, `scripts/assets/README.md`, `public/models/mannequin.glb`, `public/models/mannequin.rig.json`
- Modify: `CREDITS.md`

**Interfaces:**
- Produces the asset contract `public/models/mannequin.rig.json`:
  `{ version: 1, bones: Record<HumanBone, string /*glTF node name*/>, morphs: MorphName[], jointOffsets: Record<MorphName, Partial<Record<HumanBone, Vec3>>> /*bind-space bone-head delta at weight 1*/ }`
  where `MorphName = 'female'|'male'|'child'|'elderly'|'weightMin'|'weightMax'|'muscleMin'|'muscleMax'`.
- `mannequin.glb`:
  - One skinned body mesh (MakeHuman base mesh, all helper geometry removed) with exactly those 8 morph targets. Each is a delta from the neutral macro (gender 0.5, age 0.5, muscle 0.5, weight 0.5). `child` is age 0.1313 (≈8y) and `elderly` is age 1.0.
  - The MPFB `game_engine` rig. Switch to `default_no_toes` if finger bones are missing.
  - No textures, compressed with `gltf-transform meshopt`.

- [ ] **Step 1: Write the failing contract validator** `validate-mannequin.mjs`, run with `node scripts/assets/validate-mannequin.mjs`. It asserts:
  - the GLB parses with `@gltf-transform/core` and has 1 skin;
  - every `HumanBone` in `HUMAN_BONES`, fingers and toes included, maps to an existing joint node;
  - the morph target names equal `morphs`;
  - triangles ≤ 30000;
  - file size ≤ 3 MB;
  - every `jointOffsets` vector is finite.
- [ ] **Step 2: Run it.** Expected: FAIL (no asset).
- [ ] **Step 3: Spike (timebox: 2 hours).**
  - `pip install bpy==5.*` and fetch the MPFB 2.0.18 extension zip.
  - Load it in background `bpy` and use `HumanService.create_human()` and `HumanService.add_builtin_rig(basemesh, "game_engine")` (see MPFB `script_samples/03_adding_a_default_rig.py`).
  - For each morph: set the macro, read the evaluated vertex positions and the rig-fitted bone heads, and store the deltas as shape keys and `jointOffsets`. Remove the helper vertex groups' geometry, then export the glTF.
  - **Fallback, if the spike fails:** use Quaternius *Universal Base Characters* (CC0). If its 6 bodies share vertex counts, build `female/male/weight*/muscle*` deltas from them. If they don't, ship Regular-male and Regular-female as two meshes, with morph names limited to what exists and the validator relaxed accordingly. Tell the user in the changelog.
- [ ] **Step 4: Run the validator.** Expected: PASS. Add the MakeHuman (or Quaternius) row to `CREDITS.md`.
- [ ] **Step 5: Commit** `feat: CC0 parametric mannequin asset with morph and joint-offset contract`.

### Task 5: Body sliders drive the skinned mannequin

**Files:**
- Create: `src/character/bodyParams.ts`, `src/character/applyBody.ts`, `src/character/Mannequin.tsx`
- Test: `tests/unit/bodyParams.test.ts`, `tests/unit/applyBody.test.ts`

**Interfaces:**
- Consumes: `BodyParams` and the rig manifest contract (Task 4).
- Produces:
  - `bodyToMorphWeights(b: BodyParams): Record<MorphName, number>`. These are piecewise-linear and each weight is in [0, 1]:
    - `sex` 0.5 → both 0, 0 → female 1, 1 → male 1.
    - `age` 0.4 → neutral; 0 → child 1; 1 → elderly 1.
    - `weight` and `muscle` → their Min/Max pair.
  - `bodyToProportions(b: BodyParams): { rootScale: number; headScale: number; limbLength: number; torsoLength: number }`. The `style` presets are blended by `styleAmount`:
    - realistic `{1, 1, 1, 1}`
    - anime `{1, 1.12, 1.06, 0.97}`
    - chibi `{1, 1.65, 0.72, 0.8}`
    - heroic `{1.06, 0.9, 1.04, 1.04}`
    Then they're multiplied by `height` (rootScale × (1 + 0.15·height)) and `headSize` (headScale × lerp 0.85…1.25).
  - `applyBody(skel: THREE.Skeleton, bind: BindData, manifest, b: BodyParams, pose: Partial<Record<HumanBone, Quat>>): void`, with `BindData = { restPositions: Map<THREE.Bone, THREE.Vector3>, restQuats: Map<THREE.Bone, THREE.Quaternion> }` captured once at load. **Order matters (non-obvious):**
    1. Reset every bone to `restQuat`, and set its position to `restPosition` plus Σ wᵢ·jointOffsets[i] (converted to parent space).
    2. `updateMatrixWorld(true)` then `skel.calculateInverses()`. This re-binds, so the morphed skin and the moved joints agree.
    3. Multiply limb and torso bone local positions by `limbLength`/`torsoLength`, set `head.scale` to `headScale`, and the root scale to `rootScale`. This stretches the skin, which is intended, and doesn't re-bind.
    4. Apply `pose` quats (`bone.quaternion = restQuat * poseQuat`).
  - Re-binding in steps 1–2 runs only when the morph weights change (memoised on the weights' key), not on every pose edit.
  - `<Mannequin objectId />` loads with `useGLTF` and a meshopt decoder, uses `MeshStandardMaterial({ color: '#b9b4ad', roughness: 0.85, metalness: 0 })`, and subscribes to its object in `useScene`.
  - `getJointScreenPoints(objectId: string, camera: THREE.Camera, size: { width: number; height: number }): { bone: HumanBone; x: number; y: number; depth: number }[]` is exported from `Mannequin.tsx`. It reads a module-level registry of mounted skeletons and projects each mapped bone's world position to CSS px.

- [ ] **Step 1: Write failing tests.**
  - `neutral body gives zero morph weights`
  - `sex 0 gives female 1 male 0`
  - `chibi full gives headScale 1.65`
  - `weights stay in [0,1] for random params` (property loop, 200 samples)
  - `applyBody re-binds: bind-pose vertex of left wrist moves with leftHand joint offset`. This uses a 3-bone synthetic skeleton and a 1-vertex skinned mesh built in the test, and checks the skinned vertex position equals morphed position ± 1e-5 after step 2.
  - `pose edit does not re-bind`: spy `calculateInverses` and assert it's called 0 times on a pose-only change.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement the functions and component above.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: body sliders drive morphs, joint re-bind and stylised proportions`.

### Task 6: Viewport, gesture arbiter and camera

**Files:**
- Create: `src/input/gestureArbiter.ts`, `src/input/useCanvasInput.ts`, `src/viewport/cameraRig.ts`, `src/viewport/Viewport.tsx`
- Test: `tests/unit/gestureArbiter.test.ts`, `tests/e2e/helpers/pointers.ts`, `tests/e2e/camera.spec.ts`

**Interfaces:**
- Consumes: `useScene` (`undo`, `redo`, `select`, `camera` in the doc).
- Produces:
  - `type PointerSample = { id: number; type: 'pen' | 'touch' | 'mouse'; x: number; y: number; t: number; buttons: number; pressure: number }`
  - `type Intent = { kind: 'orbit'; dx: number; dy: number } | { kind: 'panZoom'; dx: number; dy: number; scale: number } | { kind: 'wheelZoom'; delta: number } | { kind: 'tap'; x: number; y: number; type: PointerSample['type'] } | { kind: 'handleDragStart' | 'handleDrag' | 'handleDragEnd'; x: number; y: number; target: HitTarget } | { kind: 'handleDragCancel'; target: HitTarget } | { kind: 'undo' } | { kind: 'redo' } | { kind: 'contextMenu'; x: number; y: number }`
  - `type HitTarget = { kind: 'joint'; bone: HumanBone; objectId: string } | { kind: 'gizmo'; axis: 'x' | 'y' | 'z' | 'view' | 'free' }`
  - `createGestureArbiter(hitTest: (x: number, y: number, type: PointerSample['type']) => HitTarget | null)` returns `{ down(s): Intent[]; move(s): Intent[]; up(s): Intent[]; cancel(id): Intent[]; tick(t): Intent[] }`, with these constants exported:
    - `TAP_MAX_MS = 250`, `TAP_SLOP_PX = 10`, `LONG_PRESS_MS = 500`, `LONG_PRESS_SLOP_PX = 8`.
    - `HIT_RADIUS = { pen: 12, touch: 22, mouse: 8 }`.
  - Rules:
    - **Pen or mouse-left down on a hit** → handle drag. **On empty space** → orbit (pen and mouse) or nothing yet (touch, until it's resolved as orbit, tap or long-press).
    - **One touch on empty space** → orbit. **Two touches** → panZoom, which cancels any orbit and never emits an orbit delta for the transition frame.
    - **Multi-finger taps:** all fingers up within `TAP_MAX_MS` and inside `TAP_SLOP_PX` gives 2 → undo, 3 → redo.
    - **Palm rejection:** touches are ignored while any pen is down. A touch that began before the pen is cancelled when the pen lands.
    - **Mouse:** right or middle drag past `TAP_SLOP_PX` → panZoom with dx/dy; a right-click released inside `TAP_SLOP_PX` → contextMenu; wheel → wheelZoom. The native `contextmenu` event is always prevented on the canvas.
  - `createCameraRig(camera, getCanvasSize)` wraps `camera-controls` with no domElement attached. It exposes `orbit(dx, dy)`, `panZoom(dx, dy, scale)`, `wheelZoom(d)`, `frame(box: THREE.Box3)`, `getState(): CameraState` and `setState(s)`, with `smoothTime 0.08`.
  - `useCanvasInput(canvasEl, arbiter, handlers)`:
    - Sets CSS `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; overscroll-behavior: none` on the root and canvas.
    - Calls `preventDefault` on `gesturestart`/`gesturechange`/`gestureend` and `dblclick`, and on `touchmove` with `{ passive: false }`.
    - Uses `setPointerCapture`, and a `requestAnimationFrame` `tick` to detect long-press.
  - `<Viewport/>`: an R3F `<Canvas gl={{ antialias: true, powerPreference: 'high-performance' }} dpr={[1, 2]}>` (Task 9 replaces the DPR with the quality preset) with a hemisphere light, a key directional light with soft shadows (2048 map on High, 1024 on Medium), a ground grid and contact shadows, and the camera saved to the doc on gesture end (not as a history entry). Pressing F frames the selection or the whole character.

- [ ] **Step 1: Write failing unit tests.**
  - `one touch drag on empty space orbits`
  - `orbit upgrades to panZoom when second touch lands`, which asserts no orbit intent after the second `down`.
  - `two-finger tap undoes`
  - `three-finger tap redoes`
  - `two-finger pinch is not a tap`
  - `long press emits contextMenu after 500ms`
  - `touches are ignored while a pen is down`
  - `pen down on joint starts handle drag`
  - `pointercancel mid handle drag emits handleDragCancel`
- [ ] **Step 2: Write failing e2e test** `camera.spec.ts`. It dispatches synthetic `PointerEvent`s through `helpers/pointers.ts` (`touchDrag(page, from, to)`, `multiTap(page, n)`, `pinch(page, center, startGap, endGap)`) using `page.evaluate`, so it works in both Chromium and WebKit. It asserts that `__ripple.getCameraState()` azimuth changes after `touchDrag` and the distance shrinks after `pinch`.
- [ ] **Step 3: Run the tests.** Expected: FAIL.
- [ ] **Step 4: Implement the files listed under Interfaces.**
- [ ] **Step 5: Run `npm test && npm run e2e`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: touch-first gesture arbiter, camera rig and viewport`.

### Task 7: Joint selection and touch-sized rotate gizmo

**Files:**
- Create: `src/viewport/pickJoint.ts`, `src/viewport/JointHandles.tsx`, `src/viewport/gizmoMath.ts`, `src/viewport/RotateGizmo.tsx`
- Test: `tests/unit/pickJoint.test.ts`, `tests/unit/gizmoMath.test.ts`, `tests/e2e/pose.spec.ts`

**Interfaces:**
- Consumes: `HitTarget`, `Intent`, `HIT_RADIUS` (Task 6), `useScene` (Task 2) and `getJointScreenPoints` (Task 5).
- Produces:
  - `pickJoint(points, x, y, radiusPx): HumanBone | null`. It returns the nearest joint within the radius; on a tie within 4px, the one with the smaller depth (closer to the camera) wins.
  - `<JointHandles/>`: screen-constant dots, 14px visual and `HIT_RADIUS` for hits. The selected joint is accent-coloured, 20px, with a halo. Finger joints are hidden until the hand is selected, so a whole hand isn't covered in tiny targets.
  - `ringAngleDelta(center: [number, number], prev: [number, number], cur: [number, number]): number` gives the signed screen-space angle in radians.
  - `rotateAboutAxis(q: Quat, axisWorld: Vec3, angle: number, parentWorldQuat: Quat): Quat` returns the new local quat.
  - `<RotateGizmo/>`: X/Y/Z rings in the bone's parent space, a view ring and a free trackball disc.
    - Screen radius 96px. The ring hit band is ±22px. The rings themselves are 4px wide (6px when active).
    - The ring under the pointer is highlighted. With a pen, the highlight follows the pointer even with no button down (hover-ready).
  - Drag lifecycle:
    - `handleDragStart` → `beginEdit()`.
    - `handleDrag` → `edit(d => d.objects[id].pose[bone] = …)`.
    - `handleDragEnd` → `commitEdit('Rotate <bone>')`.
    - `handleDragCancel` → `cancelEdit()`.
  - A tap on empty space → `select(null)`.

- [ ] **Step 1: Write failing tests.**
  - `picks nearest joint inside radius`
  - `prefers closer joint on screen tie`
  - `nothing picked outside radius`
  - `ringAngleDelta quarter turn = π/2`
  - `rotateAboutAxis composes with parent space`, comparing against a `THREE.Quaternion` reference within 1e-6.
  - e2e `pen drag on Y ring rotates leftUpperArm and is one undo step`
  - e2e `cancelled rotate drag restores rotation and records nothing`
  - e2e `two-finger tap undoes a rotation`
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the files listed under Interfaces.**
- [ ] **Step 4: Run `npm test && npm run e2e`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: joint picking by pointer type and touch-sized rotate gizmo`.

### Task 8: App shell, body panel and responsive layouts

**Files:**
- Create: `src/ui/tokens.css`, `src/ui/AppShell.tsx`, `src/ui/ToolRail.tsx`, `src/ui/BodyPanel.tsx`, `src/ui/BottomSheet.tsx`
- Modify: `src/App.tsx`
- Test: `tests/e2e/layout.spec.ts`

**Interfaces:**
- Consumes: `useScene` (Task 2) and `BodyParams` (Task 2).
- Produces:
  - Dark-first tokens with a light theme via `[data-theme="light"]`. Accent `#7aa2ff`, surface `#16171a`, canvas background `#1e1f23`, text `#e8e8ea`. All transitions use `--dur: 160ms`, set to 0ms under `prefers-reduced-motion`.
  - Layouts are chosen by `matchMedia`:
    - **Landscape and width ≥ 900px:** left tool rail (Select, Rotate, Undo, Redo, Frame, Focus mode) and a collapsible right panel, 320px wide.
    - **Otherwise:** full-screen viewport, a bottom toolbar and the `BottomSheet` with snap points of 35% and 85%.
  - **Focus mode** hides all chrome and leaves one floating exit button.
  - The safe-area padding comes from `env(safe-area-inset-*)`. `index.html` has `viewport-fit=cover` and `100dvh`.
  - `BodyPanel` has sliders for sex, age, weight, muscle, height, head size and style amount, plus a style segmented control.
    - Each slider calls `beginEdit` on `pointerdown`, `edit` on input, and `commitEdit('Body: <name>')` on `pointerup` or `change`, so one drag is one undo step.
    - The slider thumb is 28px wide, with a 44px hit row. Double-tapping a label resets that slider.
  - Every button has an `aria-label` and a visible focus ring.
  - `useShortcuts()` is mounted in `AppShell`. It ignores key events from inputs and maps:
    - Ctrl/Cmd+Z → undo; Ctrl/Cmd+Shift+Z or Ctrl+Y → redo;
    - F → frame; Esc → deselect; R → rotate tool.
  - A `contextMenu` intent opens a small menu (min 44px rows) with **Reset joint**, which runs as one undo step. Duplicate, mirror and attach are added in Phases 2–3.

- [ ] **Step 1: Write failing e2e tests.**
  - `Ctrl+Z / Ctrl+Shift+Z undo and redo a slider change` (desktop project)
  - `long-press on a joint opens menu and Reset joint is one undo step`
  - `all interactive controls are ≥44×44` (iPad and iPhone projects). It iterates over `page.locator('button, [role=slider], input[type=range]')` and checks `boundingBox`.
  - `landscape iPad shows tool rail; portrait shows bottom toolbar`
  - `slider drag is one undo step`
  - `focus mode hides panels and exit restores them`
  - `rotation to portrait keeps selection and camera`
- [ ] **Step 2: Run `npm run e2e`.** Expected: FAIL.
- [ ] **Step 3: Implement the files listed under Interfaces.**
- [ ] **Step 4: Run `npm run e2e`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: responsive touch-first app shell with body sliders and focus mode`.

### Task 9: PWA, context-loss recovery and quality presets

**Files:**
- Create: `src/platform/contextLoss.ts`, `src/platform/quality.ts`, `public/icons/*` (192, 512, maskable 512, apple-touch 180)
- Modify: `vite.config.ts`, `index.html`, `src/viewport/Viewport.tsx`
- Test: `tests/unit/quality.test.ts`, `tests/e2e/pwa.spec.ts`, `tests/e2e/contextLoss.spec.ts`

**Interfaces:**
- Produces:
  - `pickQuality(info: { dpr: number; maxTextureSize: number; isMobileUA: boolean; memoryGB?: number }): 'low' | 'medium' | 'high' | 'ultra'`.
  - `QUALITY: Record<Level, { dpr: [number, number]; shadowMap: number; maxTexture: number }>`:
    - low `{[1, 1], 512, 1024}`
    - medium `{[1, 1.5], 1024, 2048}`
    - high `{[1, 2], 2048, 2048}`
    - ultra `{[1, 2], 4096, 4096}`
  - Choosing a level: the iPad/iPhone UA gives ≤ high, `maxTextureSize` < 8192 gives ≤ medium, and desktop defaults to high.
  - While the camera or a handle is moving, DPR drops to the lower bound. It's restored 150ms after the movement stops.
  - `watchContextLoss(canvas, onLost, onRestored)`. On loss, call `preventDefault()` and show an overlay reading "Restoring view…". On restore, remount the R3F `<Canvas>` (the `key` changes), and the scene rebuilds from `useScene`.
  - `vite-plugin-pwa` config:
    - `registerType: 'prompt'`, with the toast "New version available — Reload", so a session never swaps mid-pose.
    - Precache the app shell and `models/*.glb`.
    - Manifest: `name: 'RipplePose'`, `display: 'standalone'`, `orientation: 'any'`, `background_color: '#16171a'`, `theme_color: '#16171a'`, `scope` and `start_url` `/RipplePose/`.
  - `index.html` gets `apple-mobile-web-app-capable` and the apple-touch-icon.

- [ ] **Step 1: Write failing tests.**
  - `iPad UA never exceeds high`
  - `small maxTextureSize caps at medium`
  - e2e `app loads offline after first visit`, using `context.setOffline(true)` and a reload.
  - e2e `scene survives forced context loss`: call `WEBGL_lose_context.loseContext()` then `restoreContext()`, and assert `__ripple.getDoc()` is unchanged and the canvas renders non-background pixels.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the files listed under Interfaces.**
- [ ] **Step 4: Run `npm test && npm run e2e`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: offline PWA, WebGL context-loss recovery and device quality presets`.

### Task 10: Phase verification, soak test and hand-off

**Files:**
- Create: `tests/e2e/soak.spec.ts`
- Modify: `CHANGELOG.md`, `PLAN.md` (status line)

- [ ] **Step 1: Write the soak test** (CI only, `webkit-ipad`). It runs 10 minutes of scripted orbit, pinch, joint rotation, slider drags, undo and redo, sampling `renderer.info.memory.{geometries,textures}` every 30s. It asserts that neither count grows after the first minute and that there are 0 console errors.
- [ ] **Step 2: Run the full suite in CI** (Chromium desktop and iPad, WebKit iPad and iPhone). Expected: all green.
- [ ] **Step 3: Write the `CHANGELOG.md` "Phase 1" entry in plain English.** It covers what's new, what isn't done yet, and a "Try this on your iPad" list:
  - install to the home screen;
  - Pencil-rotate an elbow;
  - two-finger tap to undo;
  - set the age slider to child and check the elbows still bend in the right place;
  - force-quit and reopen;
  - turn on airplane mode and reopen.
- [ ] **Step 4: Merge to `main`**, confirm the Pages deploy succeeded, and open https://sibunayy.github.io/RipplePose/ in CI's WebKit smoke test.
- [ ] **Step 5: Commit** `docs: Phase 1 changelog and status`, then send the user the URL with the try-list.
