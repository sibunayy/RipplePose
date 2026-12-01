# Phase 2 — Posing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan wave-by-wave. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Full touch-first posing studio on top of Phase 1: drag-to-pose IK + 1-tap FK rotation rings, hand/foot pinning, floor contact, natural swing-twist joint limits, mirror/copy/paste/reset tools, detailed hand poses, a 100+ pose library with categories/search/favourites, custom pose saving with memory-safe thumbnails, and a live Pose Blend slider.

**Spec:** `SPEC.md` (product brief) and `PLAN.md` (roadmap and decisions). Read both. Phase 2 adds to the Phase 1 foundation (scene document, undo history, autosave, gesture arbiter, viewport, joint rotate gizmo, app shell) without reworking them.

## Approved Defaults

- `poseMode: 'ik'` by default — 1-tap switch to `'fk'` (rotation rings).
- `posing.jointLimits: true` by default (toggleable).
- `posing.groundContact: true` by default (toggleable).
- Publish Phases 1 + 2 together to `main` after Phase 2 passes all local + CI checks; **pause for an iPad check before Phase 3**.

## Schema v2 (`src/doc/schema.ts`)

- `CURRENT_SCHEMA = 2`, `MIGRATIONS[1]`.
- `SceneObject = CharacterObject` becomes a discriminated union (forward-compatible for Phase 3 props/animals).
- On `CharacterObject`:
  - `poseRootOffset: Vec3` — character-root-space hips offset for sitting/crouching/lying, without mutating stage `position`.
  - `pins: Partial<Record<PinEffector, { position: Vec3; rotation?: Quat; pinned: boolean }>>` — `leftHand | rightHand | leftFoot | rightFoot`, in character-root local space.
  - `ikPoles?: Partial<Record<LimbId, Vec3>>` — `leftArm | rightArm | leftLeg | rightLeg`.
- On `SceneDoc`:
  - `posing: { jointLimits: boolean; groundContact: boolean }`.
- UI/tool state (`poseMode`, `activeTab`, pose clipboard, active blend state) stays in stores — **NOT** persisted in `SceneDoc` or undo history.

## Core Modules

- `src/rig/jointLimits.ts` — swing-twist decomposition about local `+Y`; asymmetric 4-quadrant elliptical cone + `[min, max]` twist clamp; hinge limits for elbows/knees/fingers; mirrored left→right symmetry.
- `src/rig/poseOps.ts` — `LIMB_GROUPS`; `mirrorPose` (matching `RELAXED_POSE` `(x, -y, -z, w)` frame convention + flipping `poseRootOffset[0]`); `blendPoses` (shortest-path slerp + `poseRootOffset` lerp + optional limit clamp); `resetBones`; `extractHandPose`/`applyHandPose`.
- `src/rig/ikSolver.ts` — analytical 2-bone Law-of-Cosines IK with pole-vector plane + soft-extension epsilon (`0.002m`) + post-clamp refinement; damped FABRIK/CCD spine chain (`spine→chest→upperChest→neck→head`); hips drag with pin preservation + optional ground contact (`lowestFootY >= 0`).
- `src/input/gestureArbiter.ts` & `src/viewport/` — new `HitTarget` variants (`ikHandle`, `poleHandle`); `ikDrag.ts`; SVG effector/pin/pole handles in `JointHandles.tsx`; joint-limit clamping in `RotateGizmo.tsx`; single undo transaction per drag (`beginEdit`/`edit`/`commitEdit`/`cancelEdit`).
- `src/poses/` — 120 presets (108+ body across `standing`, `sitting`, `action`, `fighting`, `dynamic`, `dance`, `lying`, `interaction`, plus 12 `hands`), authored via anatomical degree DSL (`poseBuilder.ts`), unit-tested against `jointLimits`, ground contact, and mirror involution. Lightweight 2D capsule-mannequin previewer (`posePreview.ts`) for built-in thumbnails (0 MB GPU); single main-renderer `160×200` capture for custom saved poses in dedicated IndexedDB key `ripplepose:custom-poses:v1` (`src/persist/poseLibrary.ts`).
- `src/ui/` — 1-tap IK/FK toggle in `ToolRail`/`BottomToolbar`; tabbed `InspectorPanel` (`Pose | Hands | Library | Body`) shared by the wide panel and compact `BottomSheet`; extended `ContextMenu` (Pin/Unpin, Reset joint, Reset limb, Mirror, Copy/Paste, Reset pose); inline custom pose save + Pose Blend slider. All touch targets ≥44×44px, transitions ≤200ms (`prefers-reduced-motion` respected).

## Global Constraints (carried forward)

- Version pins unchanged: `react`/`react-dom` `~19.3.1`, `three`/`@types/three` `~0.187.0`, `@playwright/test` exactly `1.63.0`.
- WebGL2 only. No WebGPU.
- VRM 1.0 humanoid bone names everywhere.
- All canvas gestures go through `gestureArbiter`; extend it, don't hand-roll gesture handling.
- `applyBody` order matters; rebind only on morph-weight change, not per pose edit.
- History depth 500; UI/tool state never enters history.
- Two-finger tap = undo, three-finger tap = redo; every drag is one undo step.
- Touch targets ≥44×44px; transitions ≤200ms and off under `prefers-reduced-motion`.
- Commits never name an AI model; Conventional Commits.

---

## Wave 1 — Schema v2 and joint limits

**Exit gate:** `typecheck`, `test`, `e2e` (Chromium desktop + iPad), CI WebKit, `reviewer` audit.

- [x] **Migrate schema to v2** (`src/doc/schema.ts` → `CURRENT_SCHEMA = 2`, `MIGRATIONS[1]`).
  - `SceneObject` → discriminated union keyed on `kind: 'character'`.
  - Add `poseRootOffset`, `pins`, `ikPoles?` to `CharacterObject`.
  - Add `posing: { jointLimits, groundContact }` to `SceneDoc`.
  - Migrate v1 docs (add defaults) and update `createDefaultDoc`.
- [x] **Implement `src/rig/jointLimits.ts`** — swing-twist decomposition about local `+Y`, asymmetric 4-quadrant elliptical cone, `[min, max]` twist clamp, hinge limits for elbows/knees/fingers, mirrored left→right symmetry.
- [x] **Unit tests** for joint limits: clamp correctness, twist bounds, hinge ranges, mirror symmetry.
- [x] Wire `posing.jointLimits` into `RotateGizmo.tsx` (clamp on rotate); toggle in UI.
- [x] **Commit** `feat: schema v2 posing fields and swing-twist joint limits`.

## Wave 2 — IK solver, pinning and ground contact

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

- [x] **Implement `src/rig/poseOps.ts`** — `LIMB_GROUPS`, `mirrorPose`, `blendPoses`, `resetBones`, `extractHandPose`/`applyHandPose`.
- [x] **Implement `src/rig/ikSolver.ts`** — analytical 2-bone Law-of-Cosines IK, pole-vector plane, soft-extension epsilon `0.002m`, post-clamp refinement; damped FABRIK/CCD spine chain; hips drag with pin preservation + optional ground contact (`lowestFootY >= 0`).
- [x] **Extend `gestureArbiter.ts`** with `HitTarget` variants `ikHandle` and `poleHandle`; add `ikDrag.ts`.
- [x] **SVG effector/pin/pole handles** in `JointHandles.tsx`; hand/foot pinning (`PinEffector` = `leftHand | rightHand | leftFoot | rightFoot`).
- [x] **Single undo transaction per drag** (`beginEdit`/`edit`/`commitEdit`/`cancelEdit`).
- [x] **Unit + e2e tests**: IK reach target, pin preservation under hips drag, ground contact (`lowestFootY >= 0`), pole drag, undo-per-drag.
- [x] **Commit** `feat: IK posing with pinning, spine chain and ground contact`.

## Wave 3 — Pose library, hand poses and custom saving

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

- [x] **Implement `src/poses/poseBuilder.ts`** — anatomical degree DSL.
- [x] **Author 120 presets** — 108+ body (`standing`, `sitting`, `action`, `fighting`, `dynamic`, `dance`, `lying`, `interaction`) + 12 `hands`.
- [x] **Implement `src/poses/posePreview.ts`** — lightweight 2D capsule-mannequin previewer for built-in thumbnails (0 MB GPU).
- [x] **Implement `src/persist/poseLibrary.ts`** — custom poses in IndexedDB key `ripplepose:custom-poses:v1`; single main-renderer `160×200` capture for custom thumbnails.
- [x] **Unit tests**: every preset satisfies `jointLimits`, ground contact, and mirror involution.
- [x] **Commit** `feat: 120-pose library with categories, hand poses and custom saving`.

## Wave 4 — UI polish, verification and publish

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit, `CHANGELOG.md` + `PLAN.md`.

- [ ] **IK/FK toggle** (1-tap) in `ToolRail`/`BottomToolbar`; `poseMode` default `'ik'`.
- [ ] **Tabbed `InspectorPanel`** (`Pose | Hands | Library | Body`) shared by wide panel and compact `BottomSheet`.
- [ ] **Extended `ContextMenu`** — Pin/Unpin, Reset joint, Reset limb, Mirror, Copy/Paste, Reset pose.
- [ ] **Inline custom pose save + Pose Blend slider** (live, non-persisted).
- [ ] **Library categories/search/favourites**.
- [ ] **Responsive + accessibility passes** — all touch targets ≥44×44px; transitions ≤200ms under `prefers-reduced-motion`.
- [ ] **Full suite green** (Chromium desktop + iPad, CI WebKit iPad/iPhone).
- [x] **Write `CHANGELOG.md` "Phase 2" entry** in plain English + update `PLAN.md` status.
- [ ] **Merge Phases 1 + 2 to `main`**, confirm Pages deploy, then **pause for iPad check before Phase 3**.
- [x] **Commit** `docs: Phase 2 changelog and status`.
