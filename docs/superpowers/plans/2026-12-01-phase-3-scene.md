# Phase 3 — Scene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan wave-by-wave. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single-figure posing studio into a scene builder: several characters, props you can place and snap into hands or onto heads so they follow the pose, chooseable environments, a small set of animals, and an outliner to name, hide, lock, group, duplicate and delete everything.

**Spec:** `SPEC.md` §3 (Props & environments) and `PLAN.md` row 3. Phase 3 builds on the Phase 1+2 foundation (scene document, undo history, autosave, gesture arbiter, IK/FK posing, pose library) without reworking it.

**In plain English (for the owner's approval):** four new things —
1. **More than one figure.** Add, duplicate and switch between up to 6 characters, and copy a pose from one to another.
2. **Props.** Around 25 items — swords, shields, staffs, hats, glasses, cups, phones, books, bags, chairs, tables, stools and simple shapes — that you place in the scene and snap into a hand or onto a head. Once snapped, they follow the pose.
3. **Backdrops.** Studio, empty room, street, café, forest clearing, rooftop, or just the grid.
4. **An outliner** — a list of everything in the scene, with hide, lock, rename, duplicate, group and delete.

---

## Decisions I need confirmed before coding

These are judgement calls, not mechanics. Each one changes what the phase feels like or what it ships:

| # | Decision | Why | Alternative if you say no |
|---|---|---|---|
| 1 | **Props and environments are built in code from simple shapes**, not downloaded model packs | They match the matte clay look, cost ~0 download and need no licence checks. They will look *clean and simple*, not detailed | Buy/find CC0 model packs: much more detailed, but adds megabytes to the app, per-asset licence checks in `CREDITS.md`, and a mismatched art style |
| 2 | **Animals are CC0 rigged low-poly models** (Quaternius-style), posable joint-by-joint only | Free and genuinely rigged. But a low-poly cat will not match the clay figure, and human pose presets / IK will *not* work on them | Procedural stand-in animals (shapes) — fully consistent, but crude; or move animals to Phase 7 and ship Phase 3 without them |
| 3 | **One environment at a time**, stored as a scene setting rather than a scene object | It's a backdrop, not something you group or duplicate. Far fewer edge cases | Environments as ordinary objects you can have two of and move around |
| 4 | **Moving a prop = drag it along the ground, plus height/rotation/scale controls in the panel** | A 3-axis mouse-style arrow gizmo is fiddly with a finger. Ground drag + sliders is the usable touch version of "move, rotate, scale" | A full 3-axis translate/rotate/scale gizmo like desktop 3D software |
| 5 | **Cap at 6 characters** with a friendly notice | Keeps 60fps on the iPad and respects the memory rule in `PLAN.md` | No cap — risk of a slow or crashing scene on older iPads |

If you approve all five, wave order below is final. If you change #2, animal work moves to the end and can be dropped without blocking the rest.

---

## Schema v3 (`src/doc/types.ts`, `src/doc/schema.ts`, `src/doc/defaults.ts`)

`CURRENT_SCHEMA = 3`, add `MIGRATIONS[2]`. The autosave key (`ripplepose:autosave:v1`) does **not** change — `parseSceneDoc` migrates v2 saves forward, and a corrupt or too-new save still starts fresh.

**Shared base, extracted from today's `CharacterObject`:**

```ts
interface SceneObjectBase {
  id: string;
  name: string;
  position: Vec3;
  /** Euler XYZ in radians. Replaces the Phase 2 character-only `rotationY`. */
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;   // outliner eye
  locked: boolean;    // outliner lock: no picking, no dragging
  parentId?: string;  // group membership
}
```

- `rotationY` is migrated into `rotation: [0, rotationY, 0]` and **removed**, so every object has one transform shape. `scale` defaults to `[1, 1, 1]`.
- `SceneObject = CharacterObject | PropObject | AnimalObject | GroupObject`, discriminated on `kind`.
- `CharacterObject` keeps `body`, `pose`, `poseRootOffset`, `pins`, `ikPoles` exactly as today (plus the base fields).
- `PropObject`: `kind: 'prop'`, `prop: PropKind` (library id), `variant: number` (palette/pose variant), `attachment?: PropAttachment`.
- `AnimalObject`: `kind: 'animal'`, `species: AnimalSpecies`, `pose: Partial<Record<AnimalBone, Quat>>`.
- `GroupObject`: `kind: 'group'` — transform only, no geometry.
- `PropAttachment`: `{ objectId: string; bone: HumanBone | AnimalBone; localPosition: Vec3; localQuat: Quat }` — **bone-local**, so the prop follows the pose.
- `SceneDoc` gains `environment: EnvironmentId` and `grid: boolean`. `objects`/`order` are unchanged in shape; `order` stays the draw order and the outliner's flattened sort order.

**Parser rules (`parseSceneDoc`):** today it rejects any object whose `kind !== 'character'`. It must dispatch per kind, clamp `scale` to `0.05…20` and `rotation` to finite radians, drop an `attachment` whose `objectId` or bone is unknown (prop falls back to free placement, never a lost object), reject `parentId` cycles (object is re-parented to the root rather than dropped), and keep the existing "unknown object → whole doc rejected" strictness for genuinely malformed entries.

**Unchanged:** UI/tool state (`activeTab`, pose clipboard, drag state, gizmo hover) never enters `SceneDoc` or history. History depth 500. Every drag is one transaction.

---

## Core Modules

- `src/doc/objectOps.ts` (new) — pure, testable document operations: `addObject`, `duplicateObject` (deep clone with freshly remapped ids, including `attachment.objectId` and child `parentId`s), `deleteObject` (recursively unfiles children to the root or deletes the subtree — decide and test one), `groupObjects`/`ungroup`, `renameObject`, `setVisible`/`setLocked`, `treeOf(doc)` (outliner rows with depth), and `worldMatrix(doc, id)` (walks the `parentId` chain).
- `src/scene/props.ts` (new) — the procedural prop library. Each entry: `{ id, label, category, build(): THREE.BufferGeometry | THREE.Mesh[] material, grip, defaultScale }`. Categories: `weapon`, `holdable`, `wearable`, `furniture`, `primitive`. Every geometry ≤ ~1.5k triangles; shared `sceneMaterial` so props match the clay body.
- `src/scene/environments.ts` (new) — one builder per `EnvironmentId` (`studio`, `room`, `street`, `cafe`, `forest`, `rooftop`, `grid`, `none`), each returning a group plus a suggested ambient tint. ≤ 2k triangles each, **no textures above 512px**, no dependency on Phase 4 lights. Runs under the same context-loss rebuild rule as everything else.
- `src/scene/animals.ts` (new, wave 5) — per-species GLB + rig manifest (same pattern as `mannequin.rig.json`), `createAnimalInstance` cloning via `SkeletonUtils.clone`, and a small `AnimalBone` map per species.
- `src/scene/attachment.ts` (new) — `attachToBone(doc, propId, characterId, bone)`, `detachKeepingWorldPlace(doc, propId)`, `socketFor(propKind, bone)` (the grip offset that puts a sword's handle in the palm and a hat on the crown), and `resolveAttachedWorld(...)` used by the renderer.
- `src/viewport/SceneObjects.tsx` (new) — renders props, groups and animals from the doc; `AttachedProp` re-reads its bone's world matrix each frame instead of being re-parented, so the doc stays the source of truth and a context-loss rebuild restores it.
- `src/viewport/ObjectGizmo.tsx` (new, only if decision #4 goes the gizmo route) — ground-plane translate handle for the selected object.
- `src/ui/OutlinerPanel.tsx` (new) + `src/ui/AddPanel.tsx` (new) — the `Scene` inspector tab: object rows (tap to select, eye, lock), add-object picker with categories and a 44px grid, rename field, and per-object actions (duplicate, group, ungroup, attach to joint, delete).
- `src/ui/InspectorPanel.tsx` — `InspectorTab` gains `'scene'`; `TAB_LABELS` gains `Scene`; `TABS` gains an icon. The existing tab logic (arrow keys, sheet, panel) is reused untouched.
- `src/ui/actions.ts` — `addCharacter`, `duplicateSelected`, `deleteSelected`, `groupSelected`, `attachSelectedTo`, `setEnvironment`, plus "copy pose to another character" reusing the existing `copiedPose` clipboard.
- `src/character/Mannequin.tsx` — **fix the shared-geometry disposal bug** (see below).

### Verified: multi-figure assets are already safe

An earlier draft of this plan claimed a bug where each figure disposed a model geometry shared with the others. **That claim was wrong.** `createMannequinInstance` → `captureBindData` → `takeOverGeometry` gives every instance its own `BufferGeometry`, index, skin attributes, skeleton and material; `mesh.geometry.dispose()` on unmount therefore only disposes that instance's own data. `tests/unit/mannequinAsset.test.ts` already asserts instances do not share skeleton or position attributes.

Wave 1 adds an explicit regression test for this (two instances, unmount one, the other still has its geometry and draw range) so a future "optimisation" that shares geometry can't quietly reintroduce a real problem.

---

## Global Constraints (carried forward)

- Version pins unchanged: `react`/`react-dom` `~19.3.1`, `three`/`@types/three` `~0.187.0`, `@playwright/test` exactly `1.63.0`.
- WebGL2 only. No WebGPU. VRM 1.0 humanoid bone names on characters.
- All canvas gestures go through `gestureArbiter`; extend it (new `HitTarget` variants `object`, `translateHandle`), never hand-roll pointer handling in components.
- `SceneDoc` remains the single source of truth; every Three.js object is a view rebuilt from it.
- `setCamera` autosaves with no history entry; every other edit is one transaction.
- Two-finger tap = undo, three-finger tap = redo.
- Touch targets ≥44×44px; transitions ≤200ms and off under `prefers-reduced-motion`.
- Memory: 3 characters + 10 props at 60fps on the reference iPad, 30fps on an iPhone 12-class phone; textures ≤2K mobile (this phase ships none above 512px).
- Commits never name an AI model; Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`).

---

## Wave 1 — Schema v3 and object operations

**Exit gate:** `typecheck`, `test`, `e2e` (Chromium desktop + iPad), CI WebKit, `reviewer` audit.

- [x] **Migrate to schema v3** — `CURRENT_SCHEMA = 3`, `MIGRATIONS[2]` (`rotationY` → `rotation`, add `scale`/`visible`/`locked`, add `environment: 'studio'`, `grid: true`).
- [x] **Add the object union** and `SceneObjectBase` in `src/doc/types.ts`; keep every Phase 2 field on `CharacterObject`.
- [x] **Dispatch the parser per kind**; clamp `scale`/`rotation`; drop orphaned attachments; break `parentId` cycles; keep strict rejection of malformed entries.
- [x] **Implement `src/doc/objectOps.ts`** — add/duplicate/delete/group/ungroup/rename/visible/locked + `treeOf` + `worldMatrix`.
- [x] **Add a per-instance asset-ownership regression test** — two instances, dispose/unmount one, the other keeps its own geometry, skeleton and draw range.
- [x] **Extend `src/testHooks.ts`** with `addObject`, `duplicateSelected`, `getOutlinerRows`, `setEnvironment`, `getWorldPosition(objectId)` so e2e can drive the new surface.
- [x] **Unit tests**: v2→v3 migration round-trip, id remapping on duplicate (including attachment targets), group nesting and cycle repair, hidden/locked objects excluded from picking, world transform through a parent chain.
- [x] **Commit** `feat: schema v3 scene objects with grouped transforms and safe mannequin instancing`.

## Wave 2 — Several characters

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

- [x] **Add / duplicate / delete characters** through `actions.ts`, one undo step each, auto-named `Character 2`, `Character 3`…, placed beside the previous one and framed.
- [x] **Selection and picking across figures** — `pickJointNear`/`pickIkNear` already loop `doc.order`; add the "selected figure's handles only" rule so two figures' joint handles never fight for a tap, and dim unselected figures' overlays.
- [x] **Cross-character copy/paste pose** using the existing `copiedPose` clipboard; joint limits still clamp on paste.
- [x] **"Frame all"** alongside the existing frame-selected (`viewportBridge.frame()` currently frames one character only).
- [x] **Stage-wide ground shadows** — `ContactShadows` is a fixed 5 m patch at the origin; widen/recentre it from the same stage bounds `useStageSphere` already computes.
- [x] **Character cap** (6) with a friendly notice; memory check adds no per-character geometry.
- [x] **e2e**: add a second figure → two silhouettes painted (`countPaintedPixels`), pose copied between them, undo removes it, deleting one leaves the other visible.
- [x] **Commit** `feat: multiple characters with cross-character pose copy`.

## Wave 3 — Props, placement and bone attachment

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

- [x] **Build the procedural prop library** (`src/scene/props.ts`) — 22 items across weapon / holdable / wearable / furniture / primitive, each with a declared grip.
- [x] **Render props from the doc** (`SceneObjects.tsx`), sharing one clay material.
- [x] **Place an object**: ground-plane drag through the arbiter (new `translateHandle` intent) plus panel controls for height, rotation and scale — touch-first, no mouse-style 3-axis gizmo.
- [x] **Attach to a bone**: "Attach to joint" mode, tap a joint, prop snaps to that bone via `socketFor`, follows the pose; "Detach" keeps it where it looks. One undo step each.
- [x] **Locked objects refuse picking and dragging**; hidden objects leave the draw list.
- [x] **e2e**: attach a sword to a hand, rotate the shoulder, assert the sword's screen position tracks the hand; detach and assert it stays put; hide the prop and assert it leaves picking.
- [x] **Commit** `feat: procedural props with bone attachment`.

## Wave 4 — Environments

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

- [x] **Build the environment set** (`src/scene/environments.ts`) — studio cyclorama, room, street, café, forest clearing, rooftop, grid-only, none.
- [x] **`SceneDoc.environment` + `grid`** wired to the renderer; switching is one undo step and never moves the camera.
- [x] **Ambient tint per environment** so a figure still reads on a bright street; no Phase 4 lights touched.
- [x] **Context-loss and rebuild safe** — environments are derived from the doc like everything else.
- [x] **e2e**: switch environments and assert the painted-pixel count and the absence of console errors; assert the doc round-trips through autosave.
- [x] **Commit** `feat: procedural environments and grid toggle`.

## Wave 5 — Animals (droppable)

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit.

> **Note:** after the five decisions were approved, the animals were built as **clean procedural articulated clay rigs** (not downloaded CC0 models) — same matte-clay look as the mannequin, no licence obligations, and each species ships a data manifest so a sculpted GLB can be dropped in later.

- [x] **Build animals procedurally** (`src/scene/animals.ts`) — cat, dog, bird and horse from matte-clay shapes, each with a per-species bone map in the `mannequin.rig.json` style, so bones stay data, not code, and a GLB model can replace any one later.
- [x] **Render and pose animals joint-by-joint** through the existing rotate gizmo — working spine, neck, head, ear, tail, leg and wing joints; joint limits only where a species manifest declares them.
- [x] **Bird presets** — Perched, Wings Spread and Soaring, applied from the Scene panel.
- [x] **Be honest in the UI**: animals are FK-only and do not take the human pose library or IK. No silent failure.
- [x] **Commit** `feat: procedural articulated animals with drop-in GLB manifests`.

## Wave 6 — Outliner UI, verification and publish

**Exit gate:** `typecheck`, `test`, `e2e`, CI WebKit, `reviewer` audit, `CHANGELOG.md` + `PLAN.md`.

- [x] **`Scene` inspector tab** — outliner rows with select/eye/lock/rename, add-object picker by category, duplicate/group/ungroup/attach/delete actions.
- [x] **Row affordances at 44×44px**, keyboard-reachable, and reachable in the portrait bottom sheet as well as the wide panel.
- [x] **Selection sync** — selecting in the outliner selects in the viewport and vice versa.
- [x] **Responsive + accessibility pass**; no console errors on any path.
- [x] **Perf check** — 3 characters + 10 props, no DPR or quality regression, `soak.spec.ts` still passes.
- [ ] **Full suite green** (Chromium desktop + iPad, CI WebKit iPad/iPhone).
- [x] **Write `CHANGELOG.md` "Phase 3" entry** in plain English, listing every placeholder asset honestly, and update `PLAN.md` status.
- [ ] **Merge to `main`**, confirm the Pages deploy, then **pause for the iPad check before Phase 4**.

---

## Risks, stated up front

1. **Animals** are the weak point of this phase (as `PLAN.md` already said). Low-poly CC0 animals will not match the clay figure, and they can't borrow the human pose library. Wave 5 is last and droppable.
2. **Procedural props look simple.** A sword built from a few boxes reads correctly in silhouette but is not a hero asset. Easy to replace later one item at a time, since the library is data-driven.
3. **Attachment pivots** are where "it looks wrong" complaints come from — a sword should sit in the palm, not through it. Every prop declares a grip socket, and there is an e2e test asserting a held prop tracks the hand.
4. **Group transforms** multiply edge cases (nesting, cycles, duplicate remapping). All of it is pure functions in `objectOps.ts` with unit tests, not behaviour buried in components.
5. **More figures cost memory.** The cap, the per-instance ownership test and the perf check exist to keep `PLAN.md`'s "3 characters and 10 props at 60fps" target honest.
