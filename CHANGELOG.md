# Changelog

## Phase 4 — Light & Camera

### What's new

- A new **Studio** tab at the end of the inspector, with a **Light / Camera** switch at the top. Everything for lighting and shooting lives in one tidy place, so the other tabs stay uncluttered on iPad and iPhone.
- **12 lighting presets**, one tap each: Studio 3-Point, Rembrandt, Butterfly, Split, Loop, Rim/Backlit, Noir, Golden Hour, Overcast, Neon (with two-colour gels), Campfire, and Moonlight. Each one sets up the lights and the sky for you, and you can adjust anything afterwards.
- **Your own lights** — up to 8 per scene. Choose a **Sun** (a big directional light), a **Spot**, a **Bulb**, or a **Softbox**, then set the warmth from warm to cool, add a colour gel tint, change the brightness, move it around, and soften its shadow. The app automatically keeps the number of shadow-casting lights within what your iPad handles well.
- **5 real skies you can light by**, free to use and bundled so they work with no internet: Studio, Golden Hour, Overcast, Moonlight and Warm Room (by Poly Haven). Each has a brightness slider, a 360° turn so you can choose which way the light falls, and an optional **sky backdrop** you can show or hide.
- **Drag-to-light:** tap **Drag on Figure to Aim Light**, then drag a finger or the Pencil straight across the figure. The light swings round to light exactly the spot you touched. The whole drag counts as one undo step, so two-finger tap undoes it cleanly.
- **A real camera lens:** a **14–200 mm** focal length slider, plus photographer's quick chips at **24, 35, 50, 85 and 135 mm**. One tap switches between a normal **Perspective** view and a flat **Orthographic** view (the look of a technical or pattern drawing).
- **A viewfinder frame** that dims everything outside your shot, so you can see exactly what will be in the picture. Choose **Free**, **A4 Portrait**, **A4 Landscape**, **16:9**, **1:1 Square**, or type your own pixel size.
- **5 composition overlays** you can switch on and off: **Rule of Thirds**, **Golden Ratio**, **Centre Lines**, **Safe Margins**, and a live **Horizon & Vanishing** guide that follows your camera as you orbit.
- **Camera bookmarks:** save up to **12 views** of your shot and jump back to any of them in one tap. There's also a **Free Camera / Shot Camera** switch: pose and orbit freely with the Free Camera while your framed Shot Camera stays exactly where you left it, with a light wireframe in the 3D view showing where your shot is looking. When you're happy, **match shot** in one tap.
- **Depth of field:** soft, photographic background blur, with **Tap on Subject to Focus** — tap the figure and that spot stays sharp while the background softens. This is available on Medium picture quality and above, so Low-quality devices stay smooth.
- **Your saved work just works:** any Phase 3 scene you already have at the test link opens and quietly upgrades to Phase 4 the first time you load it.

### Not done yet

Coming in Phases 5 to 8: render styles (clay, toon, line art, silhouette, normals, depth), effects like bloom, grain, vignette and colour grading, saving your own looks, layered PSD/PNG export, and importing your own 3D models.

Known limits for now:

- Depth of field is switched off automatically on Low picture quality, so older or smaller devices keep moving smoothly.
- Shadows are shared out automatically between your lights — with a big scene, the app keeps the most important lights casting shadows and lets the rest light without them.
- The Softbox light glows softly rather than casting a sharp-edged shadow, because that's how a real softbox behaves.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad, then tap the new **Studio** tab at the end of the inspector. You should see a **Light / Camera** switch at the top.
2. On the Light side, tap through a few presets — try **Rembrandt**, then **Noir**, then **Golden Hour**. The lighting on the figure should change each time, and the preset you picked should stay highlighted.
3. Add a light with **Sun**, **Spot**, **Bulb** and **Softbox**, one at a time. Slide **Warmth (Kelvin)** from warm to cool and watch the colour of the light change.
4. Add a colour gel tint, then drag **Brightness** and **Shadow softness**. The shadows should get softer as you slide.
5. Pick the **Golden Hour** sky and slide its brightness. Turn the **sky backdrop** on — the sky should appear behind the figure. Turn it off again.
6. Tap **Drag on Figure to Aim Light**, then drag your finger or Pencil across the figure's face. The light should swing round and land on that spot. Two-finger tap — the whole drag should undo in one go.
7. Still in Studio, tap **Camera**. Slide the focal length from 14 mm to 200 mm — the view should widen and then zoom in. Tap the **50 mm** and **85 mm** chips.
8. Switch to **Orthographic**. The view should flatten into a drawing-like look. Switch back to **Perspective**.
9. Turn the **viewfinder frame** on and pick **A4 Portrait**, then **16:9**. Everything outside the frame should dim.
10. Switch on **Rule of Thirds**, then **Golden Ratio**, then **Horizon & Vanishing**, and orbit the camera slowly — the horizon guide should follow the view.
11. Save a camera bookmark, orbit away, then tap the bookmark. The camera should jump straight back. Now switch to **Free Camera**, pose the figure, and check the wireframe showing your shot — then tap **match shot**.
12. Turn on **Depth of field** and tap **Tap on Subject to Focus**, then tap the figure's face. The background should soften while the face stays sharp.
13. Open a scene you saved in Phase 3. It should load and upgrade quietly, with your pose and props intact.
14. Two-finger tap to undo your last change, and three-finger tap to redo it.

## Phase 3 — Scene

### What's new

- Add up to 6 figures to your scene. Add, duplicate, switch between and delete them, copy a pose from one figure straight onto another, and tap **Frame all** to step back and see your whole scene at once.
- A set of 22 matte-clay props: weapons (sword, shield, staff, bow, pistol), things to hold (cup, phone, book, bag, umbrella), things to wear (hat, glasses), furniture (chair, table, stool, bench) and studio shapes (cube, sphere, cylinder, cone, stairs, wall) — each in 5 clay shade swatches.
- Snap a prop to a joint: one tap drops a sword into a hand, a hat onto a head, or glasses onto a face (or tap any joint you like). The prop then moves automatically with your pose. Detach it any time and it stays exactly where it looks.
- Touch-friendly placement: drag an unlocked prop smoothly along the floor with a finger or the Pencil, then fine-tune **Height**, **Position**, **Turn** and **Size** with sliders in the Scene panel.
- 8 backdrops plus a perspective grid you can switch on and off: Photo Studio cyclorama, Corner Room, City Street, Corner Café, Forest Clearing, City Rooftop, Grid-only, or None. Switching backdrops never moves your camera.
- 4 real, rigged CC0 low-poly animals by Quaternius: Cat, Dog (Shiba Inu), Bird (Eagle — with **Perched**, **Wings Spread** and **Soaring** poses) and Horse. All matte studio-shaded, real-world scale, and posable joint-by-joint: each has working spine, neck, head, ear, tail, leg and wing joints you can turn one at a time.
- A **Scene & Outliner** tab: a clean list of everything in your scene with one-tap **Hide/Show**, **Lock/Unlock**, **Rename**, **Duplicate**, **Group/Ungroup** and **Delete** — all touch-sized (44pt or more) whether your iPad is in landscape or portrait.
- iPad polish: the Props panel now fits both columns of props side by side cleanly, with zero sideways scrolling.

### Not done yet

Coming in Phases 4 to 8: your own lights and 12 lighting presets, HDRI skies, drag-to-light, focal length and composition overlays, render styles (toon, line art, depth), layered PSD/PNG export, and importing your own 3D models.

A note about the placeholders, said honestly:

- The 22 props and 8 backdrops are built in code from clean matte-clay shapes, so they match the mannequin, load instantly without internet, and keep your iPad's memory safe. They read clearly in silhouette for drawing reference. Because they're data-driven, we can swap any prop or backdrop for a sculpted model later without changing how the app works.
- The 4 animals are no longer placeholders — they're real, rigged CC0 low-poly models by Quaternius.
- Animals are posed joint-by-joint with the rotation rings. The human pose presets, drag-to-pose and the pose library don't apply to them.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad, then open the **Scene** tab and add a second figure. It should appear beside the first.
2. Pose the first figure, then copy that pose onto the second. The two should now stand the same way.
3. Tap **Frame all** — the camera should step back so you can see your whole scene at once.
4. Add a sword (Scene → Add → Weapons), then tap **Attach** and tap a hand. The sword should snap into the palm.
5. Bend that arm. The sword should move with the hand and stay in the palm the whole time.
6. Tap **Detach**. The sword should stay exactly where it is — it no longer follows the arm.
7. Add a chair and drag it along the floor with a finger or Pencil. Then use the **Height**, **Position**, **Turn** and **Size** sliders to place it just so.
8. Switch the backdrop to Corner Café, then Forest Clearing, then City Rooftop. Your camera should stay put each time. Switch the floor grid off, then back on.
9. Add a Bird, then tap **Wings Spread**. The wings should open. Rotate one wing joint and watch it bend.
10. In the **Outliner**, hide a figure, lock a prop, rename something, and group two objects together — then ungroup them.
11. Two-finger tap to undo your last change, and three-finger tap to redo it.

## Phase 2 — Posing

### What's new

- Drag a hand, foot, hip, chest or head straight to where you want it, and the arm or leg follows along naturally. This "drag-to-pose" style (IK) is now the default. A little elbow/knee direction handle lets you point the bend whichever way you want.
- Prefer to turn each joint yourself? One tap switches to rotation rings (FK), so you can bend joint by joint.
- Pin hands and feet in place, then move the hips — the feet stay planted (or the hands stay resting where you left them). Automatic floor contact keeps feet on the ground, and you can turn it off for jumps and flying poses.
- Natural joint limits (on by default, and you can turn them off) stop elbows, knees, shoulders, hips and fingers from bending backwards, so every pose stays believable.
- Mirror a pose (left ↔ right), Copy & Paste a pose, and Reset a joint, a limb, or the whole pose — in the Pose panel and in the long-press menu.
- Detailed hand poses: 12 presets (Relaxed, Open, Fist, Point, Grip, Pinch, Holding a cup, Holding a pen, Peace, Thumbs up, Claw, Flat hand) for the left hand, the right hand, or both at once.
- A built-in library of 120 poses across Standing, Sitting, Action, Fighting, Dynamic, Dance, Lying down, Two-person interaction and Hands — with search, categories and favourites.
- Save your own poses with a little preview picture, kept safely on your iPad. And a Pose Blend slider lets you smoothly mix between any two poses.
- A clean tabbed panel (Pose | Hands | Library | Body) sits on the right in landscape, and in a swipeable bottom sheet when you hold the iPad in portrait.

### Not done yet

Coming in later phases (3 to 8): props, attaching items to hands or heads, environments, more than one character, animals, your own lights, new looks, layered PSD/PNG export, and importing your own models.

Known limits for now:

- Two-person interaction poses are single-figure halves for now. You'll be able to bring two figures together once multiple characters arrive in Phase 3.
- Copy & Paste pose works on the current character. Copying a pose between two different characters comes with multi-character scenes in Phase 3.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad and tap a hand. Drag it around — the arm should follow, and drag-to-pose should already be the default.
2. With the hand still selected, find the elbow direction handle and drag it to flip which way the elbow points.
3. Tap the pose-mode switch once. Rings should appear at the joints, and you can turn each joint one at a time.
4. Pin both feet, then drag the hips down. The figure should crouch while the feet stay planted.
5. Turn Floor contact off, then drag the hips up and away — the figure should lift into the air. Turn it back on and the figure should settle back to the floor.
6. Drag an elbow or knee as far as it goes and check it stops at a natural angle instead of bending backwards.
7. Pose an arm, then tap Mirror. The other side should copy it, flipped left ↔ right.
8. Open Hands and apply the Fist preset to one hand, then "Holding a cup" to the other.
9. Open the Library, search for a pose (try "run" or "sit"), and apply it.
10. Pick two poses and drag the Pose Blend slider to about halfway (50%). The figure should sit partway between the two.
11. Save a custom pose and give it a name. Force-quit the app, reopen it, and check your pose is still there with its preview picture.
12. Two-finger tap to undo your last change, and three-finger tap to redo it.

## Phase 1 — Foundation

### What's new

- A smooth grey mannequin you can pose: tap a joint dot, then drag a coloured ring (with the Pencil or a finger) to bend it.
- Drag one finger to orbit around the figure. Pinch or drag with two fingers to zoom and pan.
- Two-finger tap undoes. Three-finger tap redoes. Long-press a joint for a menu with Reset joint.
- Body sliders: sex, age, weight, muscle, height and head size. Elbows and knees stay in the right place as the body changes.
- Four styles to switch between: Realistic, Anime, Chibi and Heroic.
- Focus mode hides the tools so you can see just the figure.
- Your work saves itself. Close the app and reopen it, and the pose is still there.
- Install it on your home screen and it works without internet.
- If the iPad drops the 3D view (it sometimes does), the app rebuilds it on its own instead of losing your pose.
- The picture quality adjusts to your iPad so it stays smooth while you move.

### Not done yet

Coming in later phases: drag-a-hand posing (IK), mirror posing, joint limits, a pose library, hand poses, props, lights and export.

Known limits for now:

- Finger joints are fiddly at the default zoom. Zoom in on the hand to pick them.
- Pencil hover isn't used on the iPad Air (it needs a newer iPad Pro).
- The app works best added to the home screen, where your saved work is kept more safely.
- There is only one character for now.
- In Chibi style the hands and feet look large — that's a known limitation for now.
- If you used RipplePose in Safari before adding it to your Home Screen, that work won't appear in the Home Screen app — iPad keeps them separate.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ in Safari, then Share, then Add to Home Screen. You should see a RipplePose icon on your home screen.
2. Open RipplePose from the home screen. It should open full-screen with the grey figure standing in the middle.
3. Drag one finger to orbit, then pinch and drag with two fingers to zoom and pan. Check that the pinch feels smooth: this relies on iPad Safari behaving as expected.
4. Tap the dot on the left elbow, then drag a coloured ring with the Pencil. The elbow should bend.
5. Tap with two fingers to undo the bend, then tap with three fingers to redo it.
6. Long-press a joint dot and choose Reset joint. That joint should go back to its starting angle.
7. Rest your palm on the screen while posing with the Pencil — nothing should undo, deselect or move.
8. Open Body and set Age to Child. The figure shrinks to a child, and the elbows and knees should still bend in the right place.
9. Drag a Body slider, then two-finger tap — the whole drag should undo in one step.
10. Try the Chibi style. The figure should turn big-headed and cute.
11. Tap Focus mode. The tools should hide. Then exit Focus mode and they should come back.
12. Force-quit the app and reopen it. Your pose should still be there.
13. Turn on Airplane Mode and reopen the app. It should still load.
14. Rotate the iPad between portrait and landscape. The layout should adjust and nothing should get cut off.

Found a problem? Just describe what you did and what you saw. A screenshot helps.
