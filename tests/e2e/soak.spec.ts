import { test, expect, type Page } from '@playwright/test';
import type { HumanBone } from '../../src/rig/humanBones';
import { canvasCenter, dispatchSteps, multiTap, pinch, touchDrag, type Pt, type Step } from './helpers/pointers';

// Real CI soak runs on WebKit iPad; locally it can be run on chromium-ipad with SOAK=1.
const MINUTES = Number(process.env.SOAK_MINUTES ?? 10);
const SAMPLE_MS = 30_000;
const BASELINE_MS = Math.min(60_000, (MINUTES * 60_000) / 2);

test.setTimeout((Math.max(MINUTES, 1) + 3) * 60_000);

type V2 = [number, number];
interface GizmoScreen {
  center: V2;
  radius: number;
  axes: Record<'x' | 'y' | 'z', { screenPoints: V2[] }>;
}

const JOINTS: HumanBone[] = ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'leftUpperLeg', 'rightLowerLeg', 'spine', 'head'];
const SLIDERS = ['Age', 'Weight', 'Muscle', 'Height', 'Head size'];

async function boot(page: Page) {
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
}

/** Panel/sheet open or closed, via the Body button and Body tab. */
async function setBodyPanel(page: Page, open: boolean) {
  const slider = page.getByRole('slider', { name: 'Weight' });
  const bodyTab = page.getByTestId('tab-body');
  if (open) {
    if (await slider.isVisible()) return;
    if (!(await bodyTab.isVisible())) {
      await page.getByRole('button', { name: 'Body', exact: true }).click();
      await expect(bodyTab).toBeVisible();
    }
    if ((await bodyTab.getAttribute('aria-selected')) !== 'true') {
      await bodyTab.scrollIntoViewIfNeeded();
      await bodyTab.click();
      await expect(bodyTab).toHaveAttribute('aria-selected', 'true');
    }
    await expect(slider).toBeVisible();
  } else {
    if (!(await bodyTab.isVisible()) && !(await slider.isVisible())) return;
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(bodyTab).toBeHidden();
    await expect(slider).toBeHidden();
  }
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
}

async function rotateRing(page: Page, bone: HumanBone, axis: 'x' | 'y' | 'z', id: number) {
  await page.evaluate((bone) => window.__ripple!.select({ objectId: 'char-1', bone }), bone);
  await page.waitForFunction(() => !!window.__ripple!.getGizmoScreen());
  const g = (await page.evaluate(() => window.__ripple!.getGizmoScreen())) as GizmoScreen;
  const pts = g.axes[axis].screenPoints;
  const i0 = Math.floor(Math.random() * pts.length);
  const path: Pt[] = Array.from({ length: 9 }, (_, k) => {
    const p = pts[(i0 + k) % pts.length]!;
    return { x: p[0], y: p[1] };
  });
  const steps: Step[] = [{ type: 'pointerdown', id, pointerType: 'pen', ...path[0]!, frames: 1 }];
  for (const p of path.slice(1)) steps.push({ type: 'pointermove', id, pointerType: 'pen', ...p, frames: 1 });
  steps.push({ type: 'pointerup', id, pointerType: 'pen', ...path[path.length - 1]!, frames: 1 });
  await dispatchSteps(page, steps);
}

test(`soak: ${MINUTES} min of mixed interaction, no leaks and no errors`, async ({ page }, testInfo) => {
  test.skip(
    !((process.env.CI && testInfo.project.name === 'webkit-ipad') || (process.env.SOAK && testInfo.project.name === 'chromium-ipad')),
    'Soak runs only in CI on webkit-ipad, or locally with SOAK=1 on chromium-ipad',
  );
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await boot(page);

  const samples: { t: number; geometries: number; textures: number; programs: number }[] = [];
  const t0 = Date.now();
  let nextSample = 0;
  const sample = async () => {
    const info = await page.evaluate(() => window.__ripple!.getRendererInfo());
    const t = Date.now() - t0;
    samples.push({ t, geometries: info.geometries, textures: info.textures, programs: info.programs });
    console.log(`soak sample t=${Math.round(t / 1000)}s geometries=${info.geometries} textures=${info.textures} programs=${info.programs}`);
  };

  const flushAutosave = () =>
    page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

  let n = 0;
  const end = MINUTES * 60_000;
  while (Date.now() - t0 < end) {
    if (Date.now() - t0 >= nextSample) {
      await sample();
      nextSample += SAMPLE_MS;
    }
    const c = await canvasCenter(page);
    switch (n % 7) {
      case 0: // one-finger orbit
        await touchDrag(page, { x: c.x - 120, y: c.y + 200 }, { x: c.x + 120, y: c.y + 160 });
        break;
      case 1: // two-finger pinch in then out
        await pinch(page, { x: c.x, y: c.y }, 120, 260);
        await pinch(page, { x: c.x, y: c.y }, 260, 120);
        break;
      case 2: // gizmo rotations on a few joints
        for (let k = 0; k < 3; k++) {
          await rotateRing(page, JOINTS[(n + k) % JOINTS.length]!, (['x', 'y', 'z'] as const)[k]!, 50 + k);
        }
        await page.evaluate(() => window.__ripple!.select(null as never));
        break;
      case 3: // body sliders in the panel / sheet
        await setBodyPanel(page, true);
        for (const name of SLIDERS) {
          await page.getByRole('slider', { name }).fill(String(Number((Math.random() * (name === 'Age' ? 1 : 2) - (name === 'Age' ? 0 : 1)).toFixed(2))));
        }
        await setBodyPanel(page, false);
        break;
      case 4: // undo, redo
        await multiTap(page, 2);
        await multiTap(page, 2);
        await multiTap(page, 3);
        break;
      case 5: // another orbit, vertical
        await touchDrag(page, { x: c.x, y: c.y - 150 }, { x: c.x + 40, y: c.y + 150 });
        break;
      case 6: // reload every 4th lap: autosave round trip
        if (n % 28 === 6) {
          const before = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc().objects['char-1']));
          await flushAutosave();
          await page.waitForTimeout(500);
          await page.reload();
          await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
          const after = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc().objects['char-1']));
          expect(JSON.parse(after).pose).toEqual(JSON.parse(before).pose);
        }
        break;
    }
    n++;
  }
  await sample();

  console.log('soak samples:', JSON.stringify(samples));
  const base = samples.find((s) => s.t >= BASELINE_MS);
  expect(base, 'a sample at or after the baseline time').toBeDefined();
  for (const s of samples.filter((s) => s.t > base!.t)) {
    expect(s.geometries, `geometries at ${Math.round(s.t / 1000)}s`).toBeLessThanOrEqual(base!.geometries);
    expect(s.textures, `textures at ${Math.round(s.t / 1000)}s`).toBeLessThanOrEqual(base!.textures);
  }
  expect(errors).toEqual([]);
});
