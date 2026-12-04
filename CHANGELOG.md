# Changelog

## Five more hairs

- **Body → Hair** now also has **Long Straight, Long Tousled, Side Braid, Bob Cut and Anime Bob**.
- Credits for them are in **Settings → About → Source & Licences** and `CREDITS.md`.
- Anime Bob is a very detailed hair (about 46,000 points) and may be a little slower to appear on an iPhone.

### Try this on your iPad

1. Body → Hair: tap each new style and check it sits on the head.
2. Change the body sliders and check the hair follows.

## Full suits and held items

- **Style → Clothes → Full suit:** Heroine Suit 1, Heroine Suit 7 and Suit M-01, each with a black version (your colour files). They keep their real printed colours and patterns. A suit replaces the top and the bottom.
- **Style → Clothes → Held item:** AKM, L1A1 and Pistol (Colt M1911A1), plus a Short Bow. They sit in the figure's hand and move with it.
- The suits and held items need a credit (CC BY 4.0). Credits are in **Settings → About → Source & Licences** and in `CREDITS.md`.

### Try this on your iPad

1. Style → Clothes → tap each Full suit; the colours should look like the MakeHuman originals and fit the body. Change the Shape sliders; the suit follows.
2. Tap a Held item; it should appear at the figure's hand. Pose the arm; it should travel with the hand.
3. Choose a suit, then a Top: the suit is replaced.

## New hair styles

- The hair choices are now your own set: **Bald, Short Messy, Short Wavy, Curly, Layers and Bangs**. The old hairs are gone.
- Scenes you saved with an old hairstyle open with the nearest new one.
- Five of your hairs are held back for now because their files carry a licence note that disagrees with the CC0 rule (details in the chat).

### Try this on your iPad

1. Body → Hair: tap each of the 6 styles; the hair should sit on the head with no gaps.
2. Change the colour swatches and the body sliders; the hair should follow.

## Joint nodes: fainter, and only the selected one shows

- The dots and diamonds on your figure are now 50% see-through by default, so they cover the figure less.
- Tap one and the others hide until you tap empty space to deselect.
- **Settings → Joint Nodes → Node opacity** slider (10-100%) changes how solid they are. It is remembered on your device.

## MakeHuman port — Phase 7 (speed and cleanup)

### What's new

- **Tidier, lighter app.** The old clothes and hair from before MakeHuman are gone for good (about 1.1 MB of models and 4,600 lines of code). Everything you wear now comes from MakeHuman; the cape and glasses are still RipplePose's own.
- **Switching expressions is instant** once the face has one: the other expressions are loaded quietly in the background.
- **Fixed on iPhone:** tapping a hand pose or library pose card while its little picture was still appearing sometimes did nothing. Every tap now counts.
- Checked again after the cleanup: bodies still match MakeHuman to within 0.04 mm (the limit is 0.1 mm), and a 10-minute non-stop workout of the app shows no memory build-up and no errors.
- Report: `docs/makehuman-port.md` section 16.

### Try this on your iPad

1. **Wardrobe**: try a few tops, bottoms, shoes, hair, the cape and glasses. All of them should fit and follow poses.
2. **Pose → Controls → Expression**: tap Smile, then Frown, Surprise and Eyes shut quickly. Each one should change straight away.
3. Use the app for a few minutes (posing, sliders, clothes): it should stay smooth.

## MakeHuman port — Phase 6 (facial expressions)

### What's new

- **Expressions!** **Pose → Controls → Expression**: Neutral, Smile, Frown, Surprise and Eyes shut, with a **Strength** slider.
- The face moves using MakeHuman's own 52 "face dials" (free, CC0), exactly as MakeHuman's Blender add-on does: checked at 5 settings, every point of the body within 0.005 mm (the limit is 0.1 mm).
- MakeHuman comes with no ready-made expressions, so the five presets are mixes of those dials chosen for RipplePose.
- An expression never moves the skeleton, so poses and clothes stay put. Each figure keeps its own expression, it's saved with the scene, and it works offline.
- Report: `docs/makehuman-port.md` section 15 and `docs/images/makehuman-phase6/`.

### Try this on your iPad

1. **Pose → Controls → Expression → Smile**, then zoom in on the face.
2. Drag **Strength** down to about 40%.
3. Try **Frown**, **Surprise** and **Eyes shut**, then **Neutral**.
4. Pick a library pose: the expression stays. Reload: it's still there.

## MakeHuman port — Phase 5 (MakeHuman poses)

### What's new

- **41 new poses from MakeHuman** in **Pose → Library**: 23 sitting poses (chairs, floor, lotus, armchair...), plus sports and action: archery, tennis, cycling, push-ups, yoga, gymnastics, snorkelling, freestyle and more. They're filed in the usual categories; search **makehuman** to see them all.
- **They look the same as in MakeHuman.** Each one was posed by MakeHuman's own Blender add-on and moved onto RipplePose's figure; checked side by side on 20 poses (pictures in `docs/images/makehuman-phase5/`). Arms, legs, head and fingers point the same way; the hips and knuckles can differ by a couple of centimetres because MakeHuman's skeleton has a few extra bones there.
- These poses are applied exactly as made, even where they go past RipplePose's joint limits (a lotus sit bends knees further than the limits allow). Anything you drag afterwards still respects the limits.
- All 41 are free (CC0) MakeHuman community poses; the authors are listed in CREDITS.md.
- Report: `docs/makehuman-port.md` section 14.

### Try this on your iPad

1. **Pose → Library**, search **makehuman**: 41 poses.
2. **Sitting → Lotus**: legs crossed on the floor, hands on the knees. Undo takes it back.
3. Try **Cyclist Waving**, **Yoga Cobra**, **Archer Hero** and **Tennis Serve**.
4. Drag a hand after picking one: posing works as usual.
5. Put on clothes and pick **Floating**: the clothes follow.

## MakeHuman port — Phase 4 (clothes, shoes and hair)

### What's new

- **Clothes now fit like MakeHuman.** Every garment is fitted to your figure the same way MakeHuman's Blender add-on does it (checked on 10 bodies: within 0.2 mm, the limit is 0.5 mm), so they follow body sliders and poses closely.
- **New pieces:** Polo, Tank top, Cargo pants, Tiered skirt.
- **Shoes!** A new Shoes row: Sneakers, Dress shoes, Boots, Ballet flats, in 4 colours. Barefoot is the default and old projects open barefoot.
- **Hair and the hat** are rebuilt the same way. "Long Messy" is a new hairstyle, because the old one wasn't free to use (its file said CC BY, not CC0).
- **The body under clothes is hidden** like in MakeHuman, so skin doesn't poke through.
- All 23 items are free (CC0) MakeHuman community assets, listed in CREDITS.md. They're saved for offline use.
- Known limit: very long coats and skirts can be pierced by the legs in big kicks or strides (there's no cloth simulation).
- Report: `docs/makehuman-port.md` section 13 and `docs/images/makehuman-phase4/`.

### Try this on your iPad

1. **Selected → Style → Clothes**: pick **Polo** + **Cargo**, then **Shoes → Sneakers**.
2. Try **Boots**, **Dress**, **Flats** and a shoe colour; **Barefoot** takes them off.
3. **Body**: drag Weight, Height and Gender end to end — clothes and shoes follow.
4. **Pose → Library**: a sitting pose and an action pose — clothes bend with the body.
5. **Style → Hair**: try every style, including the new Long Messy.

## MakeHuman port — Phase 3 (detail sliders)

### What's new

- **234 new detail sliders** in **Selected → Body → Details**: nose, eyes, mouth, ears, chin, cheeks, neck, chest, stomach, hips, arms, hands, legs, feet and more — all of MakeHuman's own fine-tuning controls.
- **A Measure group comes first:** bust, waist, hips, shoulder width, neck, and arm and leg lengths and girths — handy for setting up proportions.
- **Plain names** like "Nose hump" or "Upper arm width" instead of MakeHuman's code names.
- **Find sliders fast:** pick an area (Measure, Face, Head & neck, Torso, Arms & legs, Asymmetry), then a part; or type in the search box; or tick **Changed only** to see what you've moved.
- **Mirror left/right** (on by default): one drag changes both sides. Untick it to shape each side on its own.
- **Reset** a whole part in one tap, or double-tap a slider's name to reset just that one. Undo works as usual.
- Checked against MakeHuman's Blender add-on with **every slider on its own at both ends** (592 bodies) and 6 bodies with many sliders mixed: all within 0.005 mm (limit 0.1 mm). A detail change takes about 2 ms.
- Report: `docs/makehuman-port.md` section 12 and `docs/images/makehuman-phase3/`.

### Try this on your iPad

1. **Selected → Body → Details**: **Measure** opens first. Drag **Waist**, then **Legs → Thigh length**.
2. **Face → Nose**, drag **Nose hump**, and zoom in on the face.
3. **Arms & legs → Arms**, drag **Upper arm width (both)**: both arms change.
4. Untick **Mirror left/right** and change one arm only.
5. Search "ear"; tick **Changed only**; tap **Reset these**, then two-finger tap to undo.

## MakeHuman port — Phase 2 (new body engine)

### What's new

- **The figure is now MakeHuman's real body.** Instead of blending 8 pre-made shapes, the app builds the body from MakeHuman's own data, the same way the Blender add-on does (checked against it on 30 bodies: within 0.034 mm, the limit is 0.1 mm).
- **New Body sliders with MakeHuman's full range:** Gender, Age (baby to elderly), Muscle, Weight, Height, Proportions, Breast size, and Breast firmness (shown when the figure leans female). The old Breast and Glutes sliders are replaced; Gut stays gone.
- **Your projects still open.** Old bodies are converted: same age, same build; Glutes becomes MakeHuman's buttocks setting.
- **Styles still work:** Anime, Chibi and Heroic now stretch the new body's bones.
- **Poses, hand shapes and joint limits are unchanged** — the skeleton is the same.
- **Works offline:** the starting body comes with the app; other bodies are saved on the device once used.
- **Speed:** a slider change takes about 2 ms to compute, off the main screen thread, so dragging stays smooth.
- Clothes and hair are still the old ones, fitted to the new body; MakeHuman's own clothes come in Phase 4.
- Report with numbers and before/after pictures: `docs/makehuman-port.md` section 11 and `docs/images/makehuman-phase2/`.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ → **Selected → Body** and drag each slider end to end. It should feel smooth.
2. Slide Gender towards Female: **Breast firmness** appears.
3. Pose an arm, then change Weight: the pose stays put.
4. Try Anime, Chibi and Heroic.
5. Open a project saved before this update: it should look close to before.
6. Use the app once, turn on Airplane mode, reload: the figure still appears.
7. Optional: open https://sibunayy.github.io/RipplePose/?perf, drag a few sliders and send me a screenshot of the readout in the bottom-left corner.

## MakeHuman port — Phase 1 (foundations)

### What's new

- **The Gut slider is gone.** It was really a lump on the chest. Old projects open with a normal belly. Real stomach controls come with the new body engine.
- **Behind the scenes** (nothing else changes on screen yet):
  - A reproducible "data pack" builder turns MakeHuman's official body data into small files the app can load a few at a time.
  - A "golden reference" generator asks MakeHuman's Blender add-on (MPFB) what 30 different bodies should look like (neutral, every slider at both ends, 10 extreme mixes, 3 random ones). The new engine will be tested against these.
  - Tests already confirm the packed data rebuilds all 30 bodies to within 0.034 mm of MPFB (limit: 0.1 mm).
  - Build scripts no longer depend on files from a specific Windows computer.
- **Report:** `docs/makehuman-port.md` section 10 has details, gaps and findings.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ → **Selected → Body**: Gut is gone; Breast, Glutes, Weight and Muscle still move the figure.
2. Open a project you saved earlier: it should load normally.
3. Nothing else should look different.

## MakeHuman port — Phase 0 (research only, no body changes)

### What's new

- **RipplePose is now free software (GPL-3.0-or-later).** That lets the app reuse code from MPFB, the MakeHuman add-on for Blender. The full licence is in `LICENSE`, and **Settings → About & Device Info → Source & Licences** now names the licence and links the public source.
- **Research report:** `docs/makehuman-port.md` lists what MPFB really does, which parts of the plan were confirmed, which were wrong, and the questions I need you to answer before Phase 1.
- **Nothing about the figure, sliders, clothes or poses has changed yet.**

### Things I found that differ from the plan

- Only **41** CC0 poses exist (18 sitting, 23 sports), not 59+.
- MakeHuman ships **no** ready-made face expressions; the five presets would be authored by me.
- The brief's "up to 124 target files at once" is really **84–92**, which helps the download budget.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/, tap the gear, and scroll to **About & Device Info**.
2. Open **Source & Licences** and tap the GitHub link — it should open the public repository.
3. Confirm the app otherwise looks and behaves exactly as before.
4. Read `docs/makehuman-port.md` section 5 and answer Q1–Q3.

## Phase 12 — Clothing Fit Fix & Context-First Inspector

### What's new

- **Fixed Twisted, Warped & Clipping Clothes.** Rebuilt all 15 CC0 clothing, hat, and hairstyle models to match the figure's exact proportions with clean, region-isolated body tracking — no more head pull on jacket collars, foot pull on trouser or skirt hems, left/right leg cross-pulling, or inside-out fabric. Garments now sit cleanly off the skin and ride smoothly with your figure's shape even when you strike deep poses or push **Breast**, **Gut**, **Weight**, **Muscle**, and **Glutes**.
- **Context-First Properties Inspector (Apple Studio Warm Minimal).** Replaced the crowded, scroll-heavy tabs with **3 clean, focused top tabs**:
  - **Selected** *(automatically adapts to whatever you tap — Figure, Prop, Animal, or Group)*:
    - Tap a **Figure** for 4 crisp sub-views: **Pose** (*Controls, Library, Hands* — now with plain-English joint names like *Left Upper Arm*), **Body** (*Shape & Proportions*), **Style** (*Hair, Clothes, Wearables*), and **Move** (*Position, Turn, Size*).
    - Tap a **Prop** and **Attach to Hand**, **Clay Shades**, and **Position & Size** appear together on one clean, clutter-free screen.
    - Tap an **Animal** and you'll see only **Pose** (*Presets, Pin Paws, Floor Contact*) and **Move** — no irrelevant human controls.
  - **Scene** brings together **Layers**, **Add** (*Figures, Props, Animals, Import*), and a unified **Stage** tab combining **Backdrops**, **Floor Grid**, and **Environment Sky / HDRI** in one place.
  - **Studio** organizes **Light** (*Presets | Lights*), **Camera** (*Lens | Focus | Shots* — the single home for Depth of Field), and **Look** (*Style | Tone | FX*).
- **Less Scrolling & Remembered State.** Every panel fits comfortably on screen with instant sub-pills, iOS-style grouped inset cards in warm charcoal (Dark) and warm paper (Light) with a refined terracotta accent, and collapsible sections that remember whether you left them open or closed when switching tabs.
- **More Import Formats on the Left Toolbar.** The left toolbar's **Import** button now accepts `.zip` (with textures) and `.dae` models right alongside `.glb`, `.vrm`, `.fbx`, and `.obj`.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/, go to **Selected → Style**, and dress your figure in the **Blazer Jacket**, **Pants**, or **Pleated Skirt** — then try a deep seated or action pose and slide **Breast**, **Gut**, **Weight**, **Muscle**, and **Glutes** to confirm the clothes drape cleanly with zero twisting or skin poke-through.
2. Tap a **Figure**, a **Prop**, and an **Animal** in your scene and watch the **Selected** tab automatically switch to show only the controls that belong to that item (including plain-English joint names like *Left Upper Arm* under **Pose**).
3. Open **Scene → Stage** to tweak **Backdrops**, **Floor Grid**, and **Environment Sky / HDRI** from one spot, then jump into **Studio** to test **Light**, **Camera → Focus** (Depth of Field), and **Look**.
4. Collapse or expand a few grouped sections, switch between **Selected**, **Scene**, and **Studio**, and confirm your open/closed state stays right where you left it — try both Dark and Light appearance to see the warm charcoal and warm paper cards.
5. Tap **Import** on the left toolbar and confirm `.zip` and `.dae` files are accepted alongside `.glb`, `.vrm`, `.fbx`, and `.obj`.

## Phase 11 — Lightweight CC0 Props, Full Pose Library & Tap-Any-Hand Attach

### What's new

- **Real Lightweight CC0 1.0 3D Props.** Replaced all 14 boxy placeholder props — **Sword**, **Shield**, **Staff**, **Bow**, **Pistol**, **Cup**, **Phone**, **Book**, **Bag**, **Umbrella**, **Chair**, **Table**, **Stool**, and **Bench** — with crisp, artist-sculpted CC0 1.0 Kenney & Quaternius 3D models. All 14 combined total just **118 KB** (averaging 8 KB each!), so iPad performance stays buttery smooth while every prop supports all 5 clay shade swatches and every Look style.
- **Full Pose Library Buttons (Zero Cropping).** Rebuilt the Pose Library header and category bar so the search box gets its own full row, **+ Save Pose** and **Blend Poses** sit cleanly side-by-side with full labels, all category filter buttons wrap neatly into view (nothing cropped off the right edge!), and pose cards sit in 2 clean columns with readable, wrapping names.
- **Tap Any Character's Hand to Attach a Prop.** Select any prop and tap **Attach to Hand / Joint** — bright, easy-to-tap **L Hand** and **R Hand** badges now light up across **every character in the scene** (not just the selected one!). Tap whichever hand on whichever figure you want and the prop snaps straight into their grip. The prop card also tells you clearly who is holding it (*"Attached: Figure 2 · Left Hand"*) with **Move to Another Hand** and **Detach** buttons.
- **Attached Props Stay Attached After Reload.** Attaching or detaching a prop now saves straight to device storage right away (no waiting for the autosave timer). When you come back hours later and reload, attached props wait cleanly for the character to finish loading and snap right back into their hand.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ and open **Scene → Add Prop** — drop in a few of the new sculpted props (like **Sword**, **Cup**, **Umbrella**, or **Chair**), switch their clay shade swatches, and try a different **Look** style.
2. Open **Pose → Library** and check that the search bar has a full row, **+ Save Pose** and **Blend Poses** show their full labels side-by-side, every category filter wraps into view with nothing clipped, and the 2-column pose cards show full readable names.
3. Add a **second character** to your scene, select a prop (like the **Sword** or **Phone**), and tap **Attach to Hand / Joint** — confirm **L Hand** and **R Hand** badges light up on **both** characters.
4. Tap **L Hand** or **R Hand** on the second character to snap the prop into their grip, check that the prop card shows who is holding it (e.g. *"Attached: Figure 2 · Left Hand"*), then try **Move to Another Hand** and **Detach**.
5. Re-attach the prop to a hand, **reload the page**, and confirm the prop snaps straight back into the same character's hand once the scene finishes loading.

## Phase 10 — Real Draped Clothing, Hair, 3D Prop Gizmo & Animal IK

### What's new

- **Real Draped CC0 3D Clothing (Folds & Ripples).** The old painted-on clothing shells have been replaced with real artist-sculpted CC0 1.0 MakeHuman 3D garments — **T-Shirt**, **Sweater**, **Blazer Jacket**, **Shorts**, **Pants**, **Pleated Skirt**, plus the optional **Cape**. They carry natural fabric folds and follow your figure's poses and body sliders.
- **Default Human Hairstyles.** Human characters now start with sculpted CC0 3D hair turned on by default. Under **Body → Hair** you can pick from **9 styles** (**Bald**, **Short Clean**, **Short Messy**, **Medium Shoulder-Length Clean**, **Medium Messy**, **Long Clean**, **Long Messy**, **Short Ponytail**, **Long Ponytail**) and **6 hair colour swatches**.
- **Wearables Alongside Clothing.** **Glasses** and the sculpted CC0 **Hat (Fedora)** have moved out of the Props picker into one-tap **Wearables** toggles right beside Clothing under **Body**.
- **3D Prop Manipulation Gizmo.** Selecting an unlocked prop now shows a 3D gizmo right on the prop: drag the centre node to move it freely, drag the **Red / Green / Blue** arrows to slide cleanly along a single axis, or drag the **360° rotation rings** to spin it into place. Every drag records as a single Undo step.
- **Reactive Animal IK & Paw Pinning.** **Cat**, **Dog**, **Bird**, and **Horse** now use the same click-and-drag IK handles and pinning as human figures. Drag paws, wings, head, tail, or the gold hips dot, and tap **Pin All Paws** (or **Pin Both Feet**) to plant their feet while you crouch or shift their body.
- **iPad Portrait Top-Blur & Body Slider Fixes.** Fixed iPad Pro portrait falling into the docked landscape panel under iPadOS 27's top status-bar blur — all portrait iPads now cleanly use the top-right slide-out drawer with solid status-bar clearance in both orientations. Also renamed the lower belly slider to **Gut**, added a properly placed upper-chest **Breast** slider, and updated the **Age** slider labels to **Young / Mature**.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ in **portrait** on iPad and confirm the top status bar stays crisp and Properties slides out cleanly from the top-right without colliding with the top bar.
2. Check that your human character loads with sculpted **3D hair** already on, then open **Body → Hair** to try a few of the **9 hairstyles** and **6 colour swatches**.
3. Open **Body → Clothing** and try the new draped **T-Shirt**, **Sweater**, **Blazer Jacket**, **Shorts**, **Pants**, **Pleated Skirt** or **Cape**, then pose the figure to see the natural folds follow along.
4. Right beside Clothing, toggle **Glasses** and **Hat (Fedora)** under **Wearables** with one tap.
5. In **Body**, try the updated **Gut**, **Breast**, and **Age (Young / Mature)** sliders to see the upper chest and lower belly adjust cleanly.
6. Add any **prop** from **Scene** and select it — drag the **centre node**, the **Red / Green / Blue arrows**, and the **360° rotation rings** on the 3D gizmo, then tap **Undo** once to confirm it reverts in a single step.
7. Switch to the **Cat**, **Dog**, **Bird**, or **Horse**, drag a paw, wing, head, tail, or the gold hips dot, and tap **Pin All Paws** (or **Pin Both Feet**) to plant their feet while you move the body.

## Phase 9 — iPad QA Fixes & Studio UI Polish

### What's new

- **A studio that feels like Procreate.** The whole interface has been redesigned around calm dark and warm-white Apple-style surfaces. There's a slim pose rail down the left, and the top bar is now split into the things you reach for most: **Projects**, a real cog **Settings** icon, a one-tap **Work / Preview** quality toggle, **Export**, and a bigger top-right **Inspect** button. Sliders sit inline and compact, and the four workflow tabs — **Pose** (with **Controls | Library | Hands**), **Body**, **Scene** and **Studio** — use collapsible sections, so there's far less scrolling.
- **Properties that slide out of the way in portrait.** On iPad portrait, Properties now slides smoothly in and out from the top-right. It starts collapsed, so your figure is completely unobstructed, and opens automatically when you tap the model or press the top-right **Inspect** button. In landscape it stays docked on the right as before.
- **Real 3D cutout thumbnails.** All **120 poses** and **12 hand presets** now show high-contrast, rim-lit 3D mannequin and hand cutouts instead of flat stick icons — so you can see what a pose actually looks like before you apply it.
- **Clothing for your character.** A new **Clothing** section under **Body** adds clay outfits that follow the pose: **Casual Tee**, **Hoodie**, **Jacket**, **Shorts**, **Pants**, **Skirt** and a **Hero Cape**, each in **6 studio colours**.
- **Body and posing upgrades.** Character type now has separate **Female / Neutral / Male** options, plus new **Bust** and **Glutes** sliders and a rounder, more stylised **Chibi** head. Human knees and ankles crouch more smoothly with pinned feet, and hand-to-face movement now uses natural wrist and elbow motion. There's a gold-highlighted global root pose dot, Apple Pencil long-press on joint dots, and **3 new Cat poses**: **Sitting**, **Sleeping Upside Down** and **Running**.
- **Camera, lighting, depth of field and export fixes.** **Orthographic** view no longer blanks while you move or zoom on iPad. A new **Camera Smoothing** toggle lives in Settings. Lighting drags are faster and snap back to full crisp shadows when you let go. **Depth of Field** is halo-free, tap-to-focus depth is accurate, and there's a new **Focus Roll-Off** slider. Clay swatches have higher contrast, **Frame Subject** and **Frame All** now have distinct icons, and Export shows an accurate **Est. file size** next to working RAM. Best of all, **Layered PSDs** now keep each element's extra passes grouped and clipped — so hiding an object in Procreate or Photoshop hides its line art, shadows and AO along with it.
- **Better importing and rigging.** You can now import **`.zip`** files (with textures) and **`.dae` (Collada)** models. Elbows no longer disconnect or overextend on imported and auto-rigged models. There's a new **Chain / Snake** auto-rig preset with **Add / Remove nodes**, and the **Weight Brush** is upgraded with surface-hugging geodesic accuracy, gentler defaults, and clickable translucent 3D joint nodes right on the model.
- **Reliability fixes.** Saved custom poses no longer disappear after a reload, Outliner multi-select **Delete / Hide / Lock** now affect only the checked items, and the iPadOS 27 standalone Home Screen status-bar blur is fixed.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ and take in the new studio look. Tap through the **Pose** (**Controls | Library | Hands**), **Body**, **Scene** and **Studio** tabs and fold a few sections shut to see how much scrolling that saves.
2. In **Pose → Library**, check the new **3D cutout thumbnails** on your poses — and the hand presets under **Hands** — then apply one.
3. Rotate into **landscape**, then back to **portrait**. In portrait, tap the figure or press the top-right **Inspect** button and watch **Properties** slide in from the top-right; tap away and it slides back out.
4. Go to **Body → Clothing**, try on a **Hoodie** or the **Hero Cape**, change its colour, then strike a pose to confirm the outfit follows along.
5. Try **Female / Neutral / Male**, the **Bust** and **Glutes** sliders and the new **Chibi** head, then crouch the knees and check the feet stay pinned.
6. Switch to the **Cat** and try the new **Sitting**, **Sleeping Upside Down** and **Running** poses.
7. Turn on **Orthographic** and move/zoom — no blanking. Then turn on **Depth of Field**, tap to focus and tweak the new **Focus Roll-Off** slider.
8. Export a **Layered PSD**, open it in Procreate or Photoshop, and hide a single object — its line art, shadows and AO should hide with it.
9. Import a **`.zip`** model with textures and a **`.dae`** file, then try the **Chain / Snake** auto-rig preset and the improved **Weight Brush** joint nodes.
10. Save a custom pose, reload the app and confirm it's still there. In the **Outliner**, multi-select a few items and use **Delete / Hide / Lock** to check only those change.

## Phase 8 — Polish

### What's new

- **A tidier top bar.** **Projects** and a compact **Settings** gear icon button now sit side by side, so the things you reach for most are always one tap away.
- **Graphics Quality, your choice.** In **Settings → Graphics Quality** you'll find **Auto** (which shows the preset it picked for this device, e.g. *Auto (Medium)*), plus **Low**, **Medium**, **High** and **Ultra** if you'd rather decide yourself. If an effect is paused because the app is running at **Low** quality, a **"Switch Quality…"** button now appears right inside **Studio → Camera** and **Studio → Look** — so you can turn the quality up on the spot instead of hunting through Settings.
- **Light mode that's actually comfortable.** **Settings → Appearance** gives you **System** (matches your iPad or computer automatically), **Dark** and **Light**. Light mode keeps crisp **WCAG AA** contrast on every panel, badge and button, while the 3D stage stays neutral dark on purpose so the lighting you set up still looks accurate.
- **Help is built in.** **Settings → Help & Tips** holds the **Gestures & Shortcuts Guide** — which you can also open at any time with **?** on a keyboard — and a **Replay Welcome Tips** button for whenever you want a refresher.
- **Know what you're running on.** **Settings → About & Device Info** shows the app version, the active quality preset, your **GPU name**, and whether RipplePose is running **offline**. It also has a collapsible **Credits & Licences** panel listing everything the app borrows from: the **CC0 1.0 MakeHuman** mannequin, the **Quaternius** animals, the **Poly Haven** HDRIs, and the procedural props and backdrops.
- **Welcome Tips on first launch.** A friendly **3-step card** greets you once when you first open the app: **Pose & Touch Gestures**, then **Studio Light, Camera & Look**, then **Export to Procreate & Import Models**. Step through it with **Next** and **Back**, skip it with **Skip** if you're impatient, or land on **Start Posing** when you're ready — and replay it any time from Settings.
- **One gesture guide for everything.** The **Gestures & Shortcuts** modal has two clear tabs: **Touch & Pencil** for iPad gestures, and **Keyboard Shortcuts**, which only shows the keys that actually work on the device you're using.
- **Nicer to use with a keyboard and a screen reader.** When a dialog or modal is open, **Tab** now cycles cleanly between its buttons and nothing behind it, and **Esc** closes it and returns focus to the exact button you tapped. Status banners and toasts announce themselves properly to screen readers (**aria-live**), so you hear "Pose saved" instead of silence.
- **Reduce Motion is respected.** If **Reduce Motion** is on in your device settings, UI transitions and 3D camera moves both calm down — **Frame All** and jumping to a **camera bookmark** snap instantly instead of sliding, phasing out the motion without hiding what happened.
- **Looks right in every window.** On **iPad Split View** and in **iPhone portrait**, the top-bar pills and the contextual mode banners (**Free Camera**, **Aim Light**, **Tap to Focus**, **Attach Prop**) no longer overlap or spill off the edge — they stack neatly and stay tappable.

### What's next

That's the roadmap done! **Phases 1–8** of the core plan — Foundation, Posing, Scene, Light & Camera, Look & PNG, Export & Save, Import & Auto-Rig, and this Polish pass — are now all built.

Next is **Phase 9 — Bug Fix & Second Polish Sweep**, which starts as soon as you've worked through the iPad testing checklist and sent back anything that felt off. Nothing here is a new feature phase; it's purely me fixing what the real device turns up and sanding down the rough edges you find.

Known limits for now:

- **Very old iPads may prefer Low.** **Auto** picks a preset by reading the device, but if things feel sluggish on an older iPad, drop to **Low** in **Settings → Graphics Quality** — or use the **"Switch Quality…"** shortcut inside **Studio → Camera** and **Studio → Look**.
- **Light mode leaves the stage dark on purpose.** Panels, badges and buttons go light with the rest of the app, but the 3D stage stays a neutral dark grey so the lighting you set up isn't tinted and exports stay predictable.
- **Keyboard shortcuts need a keyboard.** The **Keyboard Shortcuts** tab only appears with a real keyboard attached (a Magic Keyboard or a desktop browser) — on a bare iPad it stays out of the way and you'll just see **Touch & Pencil**.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ fresh for the first time (or tap **Settings → Help & Tips → Replay Welcome Tips**) and read through the 3-step **Welcome Tips** card, tapping **Next**, **Back**, and finally **Start Posing**.
2. Open **Settings → Appearance** and switch from **System** to **Light**, then to **Dark** and back. Check that panels, badges and buttons stay readable in Light — and that the 3D stage still looks neutral.
3. In **Settings → Graphics Quality**, tap **Low**, then open **Studio → Look** and confirm a **"Switch Quality…"** button appears next to any effect that's paused. Tap it and pick **High** or **Ultra**.
4. Tap the **?** key on a keyboard to pop open the **Gestures & Shortcuts** guide, then flip between the **Touch & Pencil** and **Keyboard Shortcuts** tabs. Press **Esc** — it should close and put your focus back where it was.
5. With the guide open, hold **Tab** and watch the highlight cycle only through that dialog's buttons, never escaping to the app behind it.
6. Scroll to **Settings → About & Device Info** and open the collapsible **Credits & Licences** panel to see the MakeHuman, Quaternius and Poly Haven credits.
7. Turn on **Reduce Motion** in iPad **Settings → Accessibility → Motion**, come back to the app and tap **Frame All** — the camera should snap rather than glide. Turn it off again to bring the smooth moves back.
8. Rotate into **Split View** alongside another app, and in **iPhone portrait** try each of **Free Camera**, **Aim Light**, **Tap to Focus** and **Attach Prop** — the banners and top-bar pills should sit neatly without overlapping or running off-screen.

## Phase 7 — Import & Auto-Rig

### What's new

- **Bring in your own models.** A new **Import** tab under **Scene** has a **Choose 3D Model** button, and there's an **Import** button right on the toolbar too. You can also just drag a file straight onto the stage. It accepts **GLB, glTF, VRM, FBX and OBJ** files.
- **Rigged humans just work.** If you import a human character that already has a skeleton — **VRM 1.0**, **VRM 0.x**, **Mixamo**, **Rigify**, or any rigged GLB/FBX — the app spots it and drops it in as a posable **Character**. That means all **120+ poses**, the **hands**, **IK/FK**, **Look** styles and **Layered PSD / ZIP** export work on it right away, no setup.
- **A clear Import dialog.** Before a model loads you see its **file size**, **triangle count** and **texture count**, and any big textures are automatically shrunk to **2K max** so iPads don't run out of memory. If a model is genuinely heavy (**over 25 MB** or **over 100k triangles**) an amber **Heavy Model Warning** appears so you can choose **Cancel** or carry on knowingly.
- **Props or Characters, your call.** For a model with no skeleton you get a simple one-tap choice: **Add as Prop** (place it in the scene or attach it to any bone — a sword in a hand, wings on a back) or **Auto-Rig as Character**. If a rigged model doesn't line up with our poses, you can also pick **Add as Prop Instead**.
- **The Guided Auto-Rig Wizard.** The gentlest way to turn a statue into a character. It walks you through **8 taps** — **Chin**, **Neck**, **Hips**, **Shoulder**, **Elbow**, **Wrist**, **Knee** and **Ankle** — and **Mirror Left / Right** is switched on by default so one side fills in the other (or place all **13** points individually if you prefer). Tap straight on the figure to drop each pin inside the body, or drag any pin to fine-tune it. **Auto-Estimate** puts everything back to a sensible guess, and **Cancel** / **Build Rig** finish the job.
- **Paint your own weights with the Apple Pencil.** Once you have a custom character, **Body → Edit Skin Weights (Brush)** opens a proper painting tool. Choose **Add**, **Subtract** or **Smooth**, set **Size** and **Strength**, and paint straight onto the model with your Apple Pencil. Turn on **Mirror X** to paint both sides at once, and use the **Finger Paint / Orbit** toggle so fingers always orbit the model while the pencil paints.
- **See exactly what you're painting.** A live colour **heatmap** shows every joint's influence: **0% Blue → 50% Green → 100% Red**. Drag the **Test Bend** slider (**-90° to +90°**) to bend the joint and watch the skin follow while you paint — so you can fix a crumpled shoulder on the spot instead of guessing.
- **Undo without leaving the brush.** **2-finger tap Undo** and **3-finger tap Redo** step through **60 strokes** of history. **Done** saves, **Cancel** puts it all back.
- **Your models stay with you.** Custom models and painted skin weights are saved locally on your iPad, so they survive a reload and work offline. They also pack right inside **.ripplepose** project files, so a scene opens complete — model and all — on any other device.

### Not done yet

Coming in **Phase 8 — Polish**: the final pass of device tuning, first-run onboarding tips and accessibility touch-ups, plus the last round of small quality-of-life fixes.

Known limits for now:

- **Guided Auto-Rig likes simple shapes.** It's built for clean, single-piece human figures standing in a **T-pose** or **A-pose**. Complex costumes, thick hair or layered meshes may need a few quick touches with the **Weight Brush** to bend nicely.
- **Single-file models are safest.** If a `.gltf` file comes with separate picture and data files alongside it, export it as a single **`.glb`** first — that way nothing gets left behind when you move it between devices.
- **Very heavy models will still be heavy.** The **Heavy Model Warning** lets you proceed, but a model with hundreds of thousands of triangles may be slow on older iPads. Props are cheaper than full rigged characters.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad, tap **Scene → Import**, then **Choose 3D Model**, and pick a **VRM** or **Mixamo** character file (or drop one onto the stage). It should come in already posable as a **Character** — check the **Pose** tab and try a pose from the library.
2. Import an **OBJ** or **GLB** prop, choose **Add as Prop**, then attach it to a hand bone so it follows the arm as you pose.
3. Import an unrigged figure and choose **Auto-Rig as Character**. With **Mirror Left / Right** on, tap the **Chin, Neck, Hips, Shoulder, Elbow, Wrist, Knee and Ankle** markers onto the body, then tap **Build Rig**.
4. On your new character open **Body → Edit Skin Weights (Brush)**, drag the **Test Bend** slider to **+90°** at a shoulder or elbow and watch the skin stretch.
5. Switch to **Add** and paint with your Apple Pencil over the crumpled area, lowering **Strength** if it jumps too far. Turn on **Mirror X** and check the other side changed too. If you go too far, **2-finger tap** to undo the stroke.
6. Try **Smooth** over the messy patch, then **Done**. Pose the arm fully to confirm it bends cleanly.
7. Tap **Save .ripplepose**, keep it in Files, then **Open .ripplepose** again — the custom model and your painted weights should come back exactly as you left them.
8. Reload the page once and confirm your custom model is still there (it's stored on the iPad), then try opening the same file on another device to see the model travel inside it.

## Phase 6 — Export & Save

### What's new

- **A proper Export sheet.** A new **Export** button sits on the toolbar (⌘E on a Mac, Ctrl+E on Windows) and again as **"Export PSD, ZIP & Passes…"** in Studio → Look. It replaces the old one-tap Save PNG and gives you three choices: **Single Image** (PNG or JPG, with a **JPG quality** slider), **Layered PSD**, and **PNG Layers ZIP**. Every option renders at exactly your Viewfinder canvas size, so what you framed is what comes out.
- **Bigger prints without blur.** Under **Scale & Resolution**, tap **1×**, **2×** or **4×**. The app re-renders the whole scene at the bigger size rather than stretching the picture, so a 4× export stays crisp and sharp.
- **Transparent background** is there for all three formats, not just the old PNG save — handy for dropping artwork onto your own background in Procreate or Photoshop.
- **One layer per object, lined up perfectly.** Turn on **Object Layers** and choose **Occluded** (each part hides behind the ones in front, exactly like the normal picture) or **Full** (each part shows completely, even the bits that would be hidden — great for painting over later). Layers arrive in order, front to back, and your **Outliner** groups become **folders** inside the PSD, with the **Backdrop** sitting neatly at the bottom.
- **All 7 Extra Passes.** Tick **Line Art**, **Shadows Only**, **Ambient Occlusion**, **Lighting Only**, **Depth**, **Normals** or **Flat Colour-ID**. In a PSD, **Line Art**, **Shadows Only** and **Ambient Occlusion** arrive already set to **Multiply**, so you just paint or colour underneath and the lines and shading stay put. The other four (**Lighting Only**, **Depth**, **Normals**, **Flat Colour-ID**) are tucked away **hidden inside an "Extra Passes" folder** in the PSD, so your artwork still opens looking clean — turn them on from the Layers panel when you want them.
- **Made for iPad memory.** The sheet shows a live estimate of how much memory the export needs before you start. If it's too big for your iPad, tap **Fit to iPad Safe Size** once and it resizes everything to something safe. A progress bar shows how far along it is, and **Cancel** stops it cleanly at any point.
- **Straight to Procreate.** On iPad the finished file opens the **Share Sheet**, so you can tap **Procreate**, **Save Image** into Photos, or **Save to Files**. On a desktop browser it simply downloads.
- **A real Projects gallery.** A new **Projects** button in the top bar shows the name of the scene you're working on and opens a tidy gallery of **thumbnail cards**, with the one you're in marked **Current**. From there you can start a **New Scene**, **Rename** a project right on its card, **Duplicate** it to try a variation, or delete it with a safe **2-tap Delete** (the button turns into **Confirm Delete** so you can't lose work by accident).
- **Portable project files.** **Save .ripplepose** writes the whole scene — pose, props, lights, camera and Look — into a single file you can keep in Files, email to yourself, or open on another device with **Open .ripplepose**.
- **Smooth upgrade:** everything you already saved quietly carries over. Your existing scene appears as your **first project** the first time you load Phase 6, with nothing lost.

### Not done yet

Coming in **Phase 7 — Custom Assets**: importing your own 3D models (VRM, GLB and Mixamo characters) and community pose and model libraries, so you're no longer limited to the built-in mannequin, animals and props. After that, **Phase 8** is the final polish pass.

Known limits for now:

- Very large **4×** exports with many object layers can be heavy on older iPads. If the memory estimate turns red, tap **Fit to iPad Safe Size** or drop to **2×**.
- **PNG Layers ZIP** gives you one plain PNG per object, plus a folder for any Extra Passes you ticked. It carries no layer order, grouping or Multiply settings — those are PSD-only, so use **Layered PSD** for Procreate and Photoshop work.
- **Flat Colour-ID** is meant for masking and selecting, so the colours are deliberately flat and unrelated to your Look.
- Export renders at your Viewfinder size. Switch the Viewfinder to a bigger preset if you need a larger picture.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad. Your old scene should already be waiting as your first project — tap **Projects** in the top bar to see its thumbnail card.
2. Tap **Export** on the toolbar, then choose **Single Image**, pick **JPG** and drag **JPG quality** to taste. Tap **Scale & Resolution → 2×**, then export. The Share Sheet should appear — pick **Procreate** or **Save Image**.
3. Go back into **Export**, choose **Layered PSD**, turn on **Object Layers** and pick **Full**, then tick **Line Art**, **Shadows Only** and **Ambient Occlusion**. Export and open it in Procreate — you should see a layer per object, your Outliner groups as folders, the Backdrop at the bottom, and the three passes already set to Multiply.
4. Export the same thing again as **PNG Layers ZIP**, then unzip it in Files — you should get one PNG per object plus a folder of the Extra Passes you ticked.
5. Tick **Lighting Only**, **Depth**, **Normals** and **Flat Colour-ID**, export a PSD, and open it — those four should be **hidden** inside an **Extra Passes** folder until you switch them on.
6. Flip on **Transparent background** and export a **Single Image** PNG. It should open with no background at all.
7. Tap **Fit to iPad Safe Size** at 4× to watch it snap back to a safe size, then start a big export and tap **Cancel** partway — it should stop straight away with no half-finished file saved.
8. Go to **Projects**, tap **New Scene** to start fresh, then **Rename** it, **Duplicate** it, and try the 2-tap **Delete**. Finally tap **Save .ripplepose**, keep the file in Files, and open it again with **Open .ripplepose** — your scene should come back exactly as you left it.

## Phase 5 — Look (+ Quick Save PNG)

### What's new

- **Studio → Look:** the Studio tab now has a **Light / Camera / Look** switch at the top, so lighting, shooting and styling all live together in one tidy place. The main tab bar stays at 6 tabs (Scene, Pose, Hands, Library, Body, Studio), so nothing gets squeezed on iPad or iPhone.
- **7 rendering styles**, one tap each. **Shaded** (your normal full studio look), **Clay** (matte clay with 4 shade swatches — Warm Clay, Cool Stone, Terracotta and Charcoal — plus your own colour picker), **Toon** (stepped cel shading with an adjustable **Ink outline strength** slider), **Line Art**, **Silhouette**, **Normals** and **Depth**.
- **Line Art** draws crisp ink edges from the actual shape of the figure — depth edges and surface contours, not a lazy outline traced around the outside. You get **Line thickness** and **Detail sensitivity** sliders, separate **Ink** and **Paper** colour pickers, and 3 one-tap colour presets: **Black on Cream**, **Blueprint Blue**, and **Sepia on Warm**.
- **Silhouette** gives you a flat figure against a solid background, with separate **Figure** and **Background** colour pickers and a one-tap **Invert Figure & Background** button — perfect for quick blocking and value studies.
- **6 built-in Look Presets**, one tap each: **Studio Clean** (the default, neutral ACES studio look), **Cinematic** (filmic AgX contrast, warm highlights, subtle glow and grain), **Noir** (high-contrast monochrome with deep shadows and grain), **Comic Ink** (crisp ink line art on warm paper), **Soft Portrait** (gentle warmth, soft contrast, subtle glow) and **Anime Cel** (vibrant cel shading with crisp outlines).
- **Save your own Looks.** Open **My Saved Looks**, type a name in **Name this look…**, tap **Save**, and your current Look is kept safely on your device. Tap **Apply** to bring it back any time, or the bin button to delete it. Up to 24 saved Looks.
- **Tone & Exposure:** choose **ACES Filmic**, **AgX**, **Neutral** or **Reinhard** tone mapping, then slide **Exposure** from −2 to +2 EV.
- **Colour Grading:** **Warmth**, **Tint**, **Saturation**, **Contrast**, **Shadows** and **Highlights**, with a **Reset Grade** button to undo just the colour tweaks.
- **Glow & Contact Depth:** **Soft Glow (Bloom)** with **Glow strength**, **Glow threshold** and **Glow spread**; **Contact Depth (SSAO)** for soft shading where things meet; and **Focus Blur (Depth of Field)**, which stays in sync with the Camera tab's depth of field so you only switch it once.
- **Lens & Film Finish:** **Vignette**, **Film grain**, **Chromatic aberration** and **Sharpen** — the little finishing touches that make a render feel photographed rather than computer-made.
- **No slowdown when you're not using it.** In plain **Studio Clean** mode the app skips all the extra rendering work entirely, so your default view stays as quick as it was before. Effects only switch on when you actually use them. **Reset Look to Studio Clean** puts everything back in one tap.
- **1-tap Save PNG:** a **Save PNG** button now sits right on your main toolbar, and again at the top of Studio → Look. It captures your exact active Look, cropped to your Viewfinder frame, so what you see is what you get. Flip on **Transparent background** for a cut-out PNG, then use the iPad Share Sheet to drop it straight into Photos, Files, Procreate or Messages — on a desktop it just downloads.
- **Smooth upgrade:** any Phase 4 scene you already saved opens and quietly upgrades to Phase 5 the first time you load it, with your pose, props, lights and camera intact.

### Not done yet

Coming in Phase 6 — Export & Save: multi-layer exports (one layer per character or prop), layered `.psd` files, ZIP bundles of PNGs, 2× and 4× upscaling, and `.ripplepose` project files with a projects gallery. Phase 5's **Save PNG** gives you one flattened picture of what's on screen; Phase 6 is for handing finished layers to Procreate or Photoshop.

Known limits for now:

- **Soft Glow (Bloom)**, **Contact Depth (SSAO)** and **Focus Blur (Depth of Field)** pause automatically on **Low** picture quality, so slower or smaller devices stay smooth. The panel tells you when that's happening. Switch to Medium or higher to use them.
- **Focus Blur** only works in **Perspective** view — switch off Orthographic to use it.
- **Tone & Exposure** and colour grading apply to **Shaded**, **Clay** and **Toon**. The diagnostic styles (Line Art, Silhouette, Normals, Depth) are deliberately flat, so those controls are greyed out there.
- **Save PNG** captures the screen at your Viewfinder's size. Very large frames take a moment longer on older iPads.

### Try this on your iPad

1. Open https://sibunayy.github.io/RipplePose/ on your iPad, then tap **Studio** and switch the top toggle to **Look**. You should see **Save PNG**, **Look Presets**, **Rendering Style**, **Tone & Exposure**, and the fold-out effect sections.
2. Tap **Line Art**. The figure should turn into clean ink lines on paper. Slide **Line thickness** up and down, then **Detail sensitivity** — more detail should pick up smaller creases and folds.
3. Try the **Black on Cream**, **Blueprint Blue** and **Sepia on Warm** chips, then change the **Ink** and **Paper** colours yourself.
4. Tap **Toon**, then slide **Ink outline strength** from 0% to 100% — the outline should appear and thicken.
5. Tap **Silhouette**, then **Invert Figure & Background**. The two colours should swap instantly.
6. Tap **Clay** and try the **Warm Clay**, **Cool Stone**, **Terracotta** and **Charcoal** swatches, then pick your own colour.
7. Go back to the presets and tap **Cinematic**, then **Noir**, then **Comic Ink**, then **Anime Cel**. Each should visibly change the whole picture, and the one you picked should stay highlighted.
8. Open **Colour Grading**, drag **Saturation** to 0%, then tap **Reset Grade** — the colour should come back.
9. Tweak a Look you like, open **My Saved Looks**, type a name, and tap **Save**. Force-quit the app, reopen it, and your saved Look should still be there. Tap **Apply** to bring it back.
10. Frame a nice shot with the Viewfinder, then tap **Save PNG** on the toolbar. The iPad Share Sheet should appear — choose **Save Image** to drop it into Photos, or send it to Procreate.
11. Turn on **Transparent background** in Studio → Look, then tap **Save PNG** again and save it to Photos. The background should be see-through.
12. On a desktop browser, tap **Save PNG** — the file should just download.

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
