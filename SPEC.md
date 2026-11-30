# RipplePose — Product Spec

> Source brief from the project owner. PLAN.md is the roadmap built from it.

## Who you're working with

I'm a graphic designer and **I can't code**. Explain decisions in plain language, keep me updated at each milestone, and give me a URL I can open on my iPad and iPhone to test after every phase. Before you write any code, read this whole spec, ask me up to 5 questions about anything unclear, then write a phased plan in `PLAN.md` and wait for my OK.

## What we're building

A browser-based **3D posing, rigging, lighting and scene studio**, like PoseMyArt or JustSketchMe, but deeper. Artists use it for:
1. **Quick drawing reference**: pick a character, pose it, light it, frame it, export.
2. **Full 3D scenes**: several characters, props and environments, exported as layered images for Photoshop and Affinity.

It must run well on **Windows, macOS, iPad (Safari) and iPhone (Safari)**. **Touch and Apple Pencil support is the top priority**, not an extra. If a feature feels great with a mouse but clumsy on touch, it isn't finished.

## Tech stack (suggested; push back if you have a better reason)

- **Vite + TypeScript + React**, **Three.js via React Three Fiber + drei**, **Zustand** for state
- **pmndrs `postprocessing`** for camera effects
- **Installable PWA** (offline, home-screen icon on iPad and iPhone)
- WebGL2 as the baseline. WebGPU only as an optional extra, with automatic fallback.
- Use compressed assets: glTF/GLB with **Draco or meshopt** and **KTX2** textures.
- Static hosting (GitHub Pages, Netlify or Cloudflare Pages). No backend for v1.

## Core features

### 1. Characters & rigs
- **Parametric mannequin** built into the app, with sliders for age (child → adult → elderly), sex/body type, height, build, muscle/fat, head size and **stylisation** (realistic ↔ anime ↔ chibi ↔ heroic). This is how we cover the "male, female, accurate, stylised, children" presets without needing hundreds of models.
- Preset character models: realistic male/female, stylised male/female, child, plus a few body types.
- **Animals**: cat, dog, bird (perched + wings spread), horse, with rigs that suit each animal (tail, wing and ear bones).
- **Detailed hand rigs** with hand pose presets (fist, open, point, grip, pinch, relaxed, holding a cup, holding a pen).
- Face: basic expression presets if the model supports blendshapes, plus head and eye look-at.

### 2. Posing
- Tap or Pencil a joint to select it, then rotate it with an on-screen **touch-friendly gizmo** (big rings, ≥44pt targets).
- **IK mode** (drag a hand or foot and the limb follows) and **FK mode** (rotate joint by joint). Switch with one tap.
- **Pin** hands and feet so they stay put. Optional **ground contact**.
- **Mirror pose** (L↔R), **copy/paste pose** between characters, and **reset joint / reset limb**.
- **Joint limits** (on by default, can switch off) so poses stay anatomically believable.
- **Pose library**: 100+ presets in categories (standing, sitting, action, fighting, dynamic, dance, lying down, interaction/two-person, hands). Users can **save their own poses** with thumbnails.
- **Pose blending**: a slider between two poses.

### 3. Props & environments
- Props: weapons (swords, guns, bows, staffs, shields), glasses, hats, bags, chairs, tables, stools, phones, cups, books, umbrellas, vehicles (basic), primitives (cube, sphere, cylinder, stairs, wall).
- **Attach props to bones**: a sword snaps into a hand, a hat to the head, glasses to the face, and they follow the pose.
- Environments: studio cyclorama, empty room, street, café, forest clearing, rooftop, plus a **perspective grid / ground plane** option.
- Any object can be moved, rotated, scaled, duplicated, locked, hidden, grouped and renamed. **Outliner / layers panel** listing everything in the scene.

### 4. Import your own models + auto-rig
- Import **GLB/glTF, FBX, OBJ and VRM** (drag-drop on desktop, Files app on iPad/iPhone).
- If a model is already rigged, detect the skeleton and map it to our humanoid rig so presets work on it.
- If it **isn't rigged**, run a **guided auto-rig**: the user places about 8–12 markers (chin, wrists, elbows, knees, groin, etc.), like Mixamo. We generate the skeleton and compute **automatic skin weights**. Users can then fix weights with a simple **weight-paint brush** (works with Pencil pressure).
- Imported props: just place them, or attach them to a bone.
- ⚠ This is the hardest feature. Build it **last**, as its own phase, and tell me honestly what quality to expect.

### 5. Lighting
- Light types: key/fill/rim, point, spot, area and directional, each with colour temperature (Kelvin), intensity and shadow softness.
- **Lighting presets**: Rembrandt, butterfly, split, loop, rim/backlit, noir, golden hour, overcast, neon (two-colour), campfire, moonlight, studio 3-point.
- **HDRI environments** (CC0, e.g. Poly Haven) with rotation.
- **Drag a light on screen**: users drag a point on the model and the light moves to light that spot. Very intuitive on touch.
- Shadow quality setting that adapts to the device.

### 6. Camera
- Focal length in mm (14–200) and an **aspect ratio / canvas size** set to match the artist's canvas (A4, 16:9, square, custom px).
- **Composition overlays**: rule of thirds, golden ratio, centre lines, safe margins, and perspective/horizon lines.
- **Camera bookmarks** (save views), plus a free camera and a camera viewport.
- Depth of field (focus by tapping on the subject), and orthographic mode.

### 7. Render styles & post-processing
- Viewport styles: **shaded, clay/matte, toon/cel, outline-only (line art), silhouette, normals, depth**.
- Post effects: tone mapping, exposure, colour grading/LUT, bloom, vignette, film grain, chromatic aberration, SSAO, DOF, sharpen.
- **Post-processing presets** (cinematic, noir, comic ink, soft portrait, anime). Users can save their own.

### 8. Saving, loading & export
- **Autosave** to the browser (IndexedDB/OPFS), plus **Undo/Redo** with a deep history.
- **Save project** as a single file (e.g. `.ripplepose`, a zip with scene JSON + any imported assets). **Load** it on any device.
- Projects gallery on the home screen, with thumbnails.
- **Export image**: PNG/JPG at the camera's resolution, with upscale (2×/4×) and a **transparent background** option.
- **Export layers** (key feature for Photoshop/Affinity):
  - Each object rendered as **its own PNG from the camera's view**, same size, perfectly aligned. Option: **"occluded"** (only the visible pixels) or **"full"** (whole object, ignoring what's in front).
  - Extra passes: **line art, depth, normals, AO, shadows-only, lighting-only, flat colour ID mask** (each object a flat unique colour, for quick selections).
  - Export as **one layered `.psd`** (e.g. with the `ag-psd` library; Affinity opens PSD) **and** as a **ZIP of PNGs**.
- On iPad/iPhone, export through the **Share sheet** (`navigator.share` with files), with a download fallback. There's no File System Access API on iOS, so don't rely on it.

## Touch, Pencil & input (top priority)

- Use **Pointer Events** everywhere. Treat `pointerType` `pen`, `touch` and `mouse` differently:
  - **Pencil** = precise: select and drag joints, gizmo handles, and weight painting (with pressure).
  - **Finger, 1 finger on empty space** = orbit. **2 fingers** = pan + pinch-zoom. **1 finger on an object** = select.
  - **2-finger tap = undo, 3-finger tap = redo** (Procreate habits).
  - **Long-press** = context menu (duplicate, mirror, reset, delete, attach).
  - Pencil **hover** preview (iPad Pro M2+) to highlight the joint under the tip.
- Block Safari's own gestures inside the canvas (page pinch-zoom, double-tap zoom, rubber-band scroll, text selection, callout menu). Respect **safe areas** and the Home indicator.
- All touch targets ≥ **44×44pt**. Joint handles stay a readable size at any zoom. Selected joints get a clear highlight.
- **Mouse/keyboard**: full desktop shortcuts (W/E/R for move/rotate/scale, F to frame, Ctrl/Cmd+Z, etc.) and right-click menus.
- Layout:
  - **iPad landscape**: slim tool rail on the left, collapsible properties panel on the right, library drawer from the bottom.
  - **iPad portrait / iPhone**: full-screen viewport, bottom tool bar, **bottom sheets** for panels.
  - **Desktop**: docked panels.
- Panels can hide completely (**focus mode**) so the canvas gets the whole screen.
- Every action reachable within 2 taps for the core loop: *pick character → pose → light → frame → export*.

## Performance targets
- 60fps on iPad (M1 or newer) with 3 characters + 10 props. 30fps+ on iPhone 12-class devices.
- iOS Safari kills tabs that use too much memory. Keep textures ≤2K on mobile, lazy-load the asset library, dispose unused GPU resources, and show a warning before heavy imports.
- **Quality presets** (Low/Medium/High/Ultra), auto-picked per device and changeable by the user.
- Viewport can drop quality while moving and render full quality when still.

## Assets
- Use **CC0/commercially safe assets only** (e.g. Quaternius, Kenney, Poly Haven, MakeHuman exports). Keep a `CREDITS.md` with every asset's source and licence.
- Where good free assets don't exist, build simple **procedural placeholders** and tell me which ones need proper models later.
- Asset library has search, categories, favourites and "recently used".

## Visual design
- Calm, professional, dark-first UI (with a light theme) that keeps attention on the canvas. Think Procreate meets Blender, not a game launcher.
- Consistent icon set, clear active states, smooth but quick transitions (≤200ms), and full accessibility (contrast, labels, reduced-motion).

## Build phases (suggested; refine in PLAN.md)
1. **Foundation**: project setup, PWA, viewport, camera controls (touch + mouse), the mannequin, basic select/rotate joints, undo/redo, autosave. *Test URL to me.*
2. **Posing**: IK/FK, pinning, mirror, joint limits, hands, pose library + save custom poses.
3. **Scene**: props, attach-to-bone, environments, outliner, multiple characters, animals.
4. **Light & camera**: lights, presets, HDRI, drag-to-light, camera settings, overlays, DOF.
5. **Look**: render styles, post-processing + presets.
6. **Export**: PNG/JPG, transparent, layers per object, passes, PSD + ZIP, share sheet, project save/load.
7. **Import + auto-rig**: importers, skeleton mapping, guided auto-rig, weight painting.
8. **Polish**: performance tuning per device, onboarding tips, accessibility, bug bash on real iPad/iPhone/Windows/Mac.

## Definition of done (every phase)
- Works in **Safari on iPad and iPhone**, Chrome and Edge on Windows, and Safari and Chrome on Mac.
- No console errors, and no memory crash on iPhone after 10 minutes of use.
- You've tested the main flows yourself (e.g. with Playwright, including a mobile Safari/WebKit profile) and told me what you tested.
- Short plain-English changelog: what's new, what's not done yet, what I should try.
