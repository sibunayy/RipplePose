# RipplePose — Plan

This is the roadmap for building RipplePose from `SPEC.md`. It is written for you, not for programmers: each phase says what you'll be able to try, and each decision says why in one line. The step-by-step build instructions for the current phase live in `docs/superpowers/plans/`.

**Status:** All 8 roadmap phases — Foundation, Posing, Scene, Light & Camera, Look & PNG, Export & Save, Import & Auto-Rig, and Polish — are now built and live at https://sibunayy.github.io/RipplePose/. **Phase 9 — iPad QA Fixes & Procreate-Style UI Polish** is also built and ready for your follow-up iPad check once CI publishes it: it delivers the Procreate-inspired studio redesign, slide-out Properties in portrait, real 3D cutout thumbnails, character clothing, body and posing upgrades, camera/lighting/depth-of-field/export fixes, better importing and rigging, and the fixes for the issues your iPad testing turned up. Older saves upgrade automatically when you open them — each earlier phase upgrades itself to the next.

**Test link (after each phase):** https://sibunayy.github.io/RipplePose/
Open it in Safari on your iPad, then *Share → Add to Home Screen* to use it like an app. The home-screen version keeps your work much more safely than a Safari tab (see "Your work is safe" below).

---

## What you told me

| Question | Your answer | What it means for the plan |
|---|---|---|
| How detailed? | Roadmap + detailed Phase 1 | Each later phase gets its detailed build plan only after you've tested the one before it. |
| Character look | Smooth artist mannequin | Clean, anatomically proportioned body, no skin detail, matte grey "clay" finish. |
| Hosting | GitHub Pages | One fixed link that updates when each phase is finished. Nothing for you to set up (one possible exception, see Phase 1). |
| Test device | iPad Air 11" (2022, M1, Apple Pencil 2) | This is the reference device. Every phase must feel right on it. Pencil **pressure and tilt** are supported. Pencil **hover** isn't (that needs an M2-or-newer iPad Pro), so hover is an optional extra. |

---

## The big decisions (and why)

1. **One body, many shapes.** The mannequin is a single CC0 body from the MakeHuman project (free for any use). It has built-in shape controls for sex, age, weight and muscle. Height, head size and style (anime, chibi, heroic) change the body's proportions. So one model covers child, adult, elderly, male, female and stylised, instead of hundreds of separate models.
   *Fallback:* if the MakeHuman tool can't be automated, we use Quaternius's CC0 base characters (also free) and build the shape sliders from those. I'll tell you if that happens.

2. **The skeleton follows the body.** When a slider makes the body shorter or wider, the joints move with it. If they didn't, a child's elbow would bend in the wrong place. Many posing apps get this wrong. It's built in from Phase 1.

3. **Standard joint names.** Every character uses the same joint names, borrowed from the VRM avatar standard. So a pose saved on the mannequin also works on a VRM or Mixamo model you import in Phase 7.

4. **Touch is designed first, then mouse.** One "gesture brain" decides what every finger, Pencil stroke or mouse drag means:
   - Pencil selects and drags joints precisely.
   - One finger on empty space orbits the view.
   - Two fingers pan and zoom.
   - Two-finger tap undoes, three-finger tap redoes.
   - Long-press opens a menu.
   - **Palm rejection:** while the Pencil is on the screen, touches from your hand are ignored.

5. **Big, friendly handles.** Joint dots look small but have a 44-point touch area. The rotate tool uses thick rings sized for fingers. Standard 3D tools use hairline rings meant for a mouse, so we don't use them.

6. **Your work is safe.** Every change autosaves within a second, and also when you switch apps. Undo keeps 500 steps. The app asks iPadOS to keep its data permanently, which works best from the home-screen app. Safari can delete data for a site you haven't used in a week. A damaged or outdated save never opens to a blank screen: the app keeps a copy and starts fresh.

7. **It survives iPad memory limits.** iPadOS sometimes wipes a web app's 3D graphics to free memory. RipplePose rebuilds the scene automatically instead of crashing. Exports in Phase 6 are built one layer at a time for the same reason (see the risks section).

8. **Stack.** We're keeping the one you suggested: Vite, TypeScript, React, React Three Fiber, Zustand and pmndrs postprocessing, installable as a PWA. There are two changes:
   - **No WebGPU for now.** The effects library we need for Phase 5 only works with WebGL2. Every device you listed runs WebGL2 well. We can revisit WebGPU in Phase 8.
   - **Our own camera and gesture code instead of the standard orbit controls.** The standard controls take over every touch, and that would fight with joint dragging and the undo/redo taps.

---

## Phases

Each phase ends the same way:
- A new version at the test link.
- A short changelog covering what's new, what isn't done yet, and what to try.
- Automated tests run in Chrome and in WebKit (Safari's engine), including an iPad-sized touch profile.
- Your check on the iPad.

| # | Phase | What you'll be able to do | Main risk, and how we handle it |
|---|---|---|---|
| 1 | **Foundation** | Open the app on iPad and install it to the home screen. See the mannequin, orbit and zoom with fingers or mouse, and tap a joint and rotate it with the Pencil. Change body sliders (sex, age, build, muscle, height, head size, style). Undo/redo with two- and three-finger taps. Close the app and find your pose still there. | Automating the MakeHuman export. This is tried first, with the Quaternius fallback ready. |
| 2 | **Posing** | Drag a hand or foot and the arm or leg follows (IK), or rotate joint by joint (FK), switching with one tap. Pin hands and feet. Mirror a pose, copy and paste it, reset a joint or limb. Joint limits keep poses believable. Detailed hand poses. Pose library (100+), saving your own poses with thumbnails, and blending between two poses. | Natural-looking IK. Arms and legs use a precise two-joint solver with a knee/elbow direction handle, so they don't jitter. Spine and tails use a softer chain solver. Joint limits use cone and twist limits rather than simple angle clamps. |
| 3 | **Scene** | Add props (weapons, furniture, hats, glasses, cups, phones and basic primitives) and snap them to hands, heads or faces. Add environments: studio, room, street, café, forest, rooftop and a perspective grid. Use several characters, animals (cat, dog, bird, horse) and an outliner to name, hide, lock, group and duplicate. | Good free animal rigs. I'll list which animals and props are placeholders that need better models later. |
| 4 | **Light & camera** | Key, fill, rim, spot and area lights with Kelvin colour. 12 lighting presets (Rembrandt, noir, golden hour and others). HDRI skies. Drag on the body to aim a light at that spot. Focal length (14–200mm), canvas size and ratio, composition overlays, saved camera views, and tap-to-focus depth of field. | Shadow cost on iPad, handled by quality presets. |
| 5 | **Look** | Shaded, clay, toon, line-art, silhouette, normals and depth views. Effects like bloom, grain, vignette, colour grading and soft shadows (SSAO). Presets (cinematic, noir, comic ink, anime) and saving your own. | Line art quality. It's drawn from depth and surface-direction edges, not a simple outline. |
| 6 | **Export** | PNG/JPG at your canvas size, up to 4× upscale, transparent background. One layer per object (occluded or full). Line art, depth, normals, AO, shadow, lighting and colour-ID passes. Layered PSD and a ZIP of PNGs, through the iPad Share sheet. Save and open `.ripplepose` project files and a projects gallery. | **iPad memory.** A 4096×4096 layer takes about 67 MB in memory, so 15 layers at once would crash Safari. Layers are rendered and added to the file one at a time, large images are rendered in tiles, and the app warns before an export that's too big for the device. |
| 7 | **Import & auto-rig** | Bring in GLB, glTF, FBX, OBJ and VRM models. Rigged models are matched to our skeleton so presets work on them. Unrigged models get a guided auto-rig: you place about 10 markers, and we build the skeleton and skin weights. Then you fix weights with a Pencil-pressure brush. | The hardest feature. **Honest expectation:** close to Mixamo quality for a clean, single-piece human body in a T or A pose. Weaker for loose clothing, hair, multi-part models or unusual shapes, which is what the weight brush is for. Heavy imports get a memory warning first. |
| 8 | **Polish** | Device-tuned quality presets, onboarding tips, an accessibility pass (labels, contrast, reduced motion), a light theme check, and a bug bash on iPad, iPhone, Windows and Mac. | iPhone testing. Until someone tests on a real iPhone, iPhone support relies on the automated WebKit phone profile. |

---

## Rules every phase follows

- **CC0 or commercially safe assets only.** Every one is listed in `CREDITS.md`. Simple stand-in shapes are flagged as placeholders.
- **Touch targets of at least 44×44 pt**, and the core loop (*pick → pose → light → frame → export*) is never more than 2 taps deep.
- **Memory budget:** textures 2K max on mobile, the library loads on demand, unused graphics are freed, and the app shouldn't crash after 10 minutes of use.
- **Speed targets:** 60fps on your iPad with 3 characters and 10 props, 30fps or better on iPhone 12-class phones. The view lowers its quality while you move it and sharpens when you stop.
- **No console errors**, with automated tests on every change before it reaches the test link.

---

## What I need from you

1. **Your OK on this plan**, or what to change.
2. **After each phase:** 10 minutes on your iPad with the changelog's "what to try" list, then tell me what felt wrong. Things like "the ring was hard to grab" are exactly the feedback that matters.
3. **Possibly one setting, once:** if the first deploy fails, I'll ask you to open GitHub → Settings → Pages and set *Source* to **GitHub Actions**. It takes about 30 seconds and I'll walk you through it.
