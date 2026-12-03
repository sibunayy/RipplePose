/*
 * Phase report pictures: MPFB's own body (the golden fixture, exported from Blender) next to the
 * RipplePose engine's body for the same sliders, drawn by the same renderer. The RipplePose figure
 * is tinted by its distance from MPFB's (grey = identical, red = 0.1 mm, the golden tolerance).
 *
 *   MH_PACK_DIR=<pack> MH_SCREENSHOTS=<out-dir> npx vitest run tests/golden/screenshots.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, it } from 'vitest';
import type { MacroInfo } from '../../src/makehuman/macro';
import { makeCore } from '../helpers/mhEngine';
import { loadGroundedFixture, readManifest } from './lib';

const out = process.env.MH_SCREENSHOTS;
const dir = process.env.MH_PACK_DIR;
const PHASE2 = [
  'neutral',
  'x-old-female-maxweight-minmuscle',
  'x-child-maxheight',
  'x-young-female-maxcup-minfirm-maxweight',
  'x-male-maxheight-maxmuscle-maxweight',
  'x-baby-minweight',
];
const PHASE3 = ['d-face', 'd-body', 'd-asym', 'd-old-female-breast', 'd-random-00', 'd-random-01'];
const CASES = process.env.MH_SCREENSHOT_SET === 'phase3' ? PHASE3 : PHASE2;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#1d1e21;font:600 15px system-ui;color:#e8e6e3">
<div style="position:absolute;top:12px;left:0;width:50%;text-align:center">MPFB 2.0.18 (Blender)</div>
<div style="position:absolute;top:12px;left:50%;width:50%;text-align:center">RipplePose engine</div>
<div id="cap" style="position:absolute;bottom:10px;width:100%;text-align:center;font-weight:400;font-size:13px"></div>
<script type="module">
import * as THREE from './three.module.js';
const grey = [0.72, 0.7, 0.68];
window.draw = (mpfb, ours, index, caption) => {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(2); r.setSize(900, 700); document.body.appendChild(r.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(1, 2, 3); scene.add(sun);
  const make = (pos, colors, x) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: colors ? 0xffffff : new THREE.Color().setRGB(...grey, THREE.SRGBColorSpace), vertexColors: !!colors, roughness: 0.8 }));
    m.position.x = x; scene.add(m);
  };
    const col = []; let worst = 0;
  for (let i = 0; i < ours.length; i += 3) {
    const d = Math.hypot(ours[i] - mpfb[i], ours[i + 1] - mpfb[i + 1], ours[i + 2] - mpfb[i + 2]) * 1000;
    worst = Math.max(worst, d);
    const t = Math.min(1, d / 0.1);
    const c = new THREE.Color().setRGB(grey[0] + (0.9 - grey[0]) * t, grey[1] * (1 - t) + 0.15 * t, grey[2] * (1 - t) + 0.15 * t, THREE.SRGBColorSpace);
    col.push(c.r, c.g, c.b);
  }
  make(mpfb, null, -0.62); make(ours, col, 0.62);
  scene.background = new THREE.Color(0x1d1e21);
  let top = 0; for (let i = 1; i < mpfb.length; i += 3) top = Math.max(top, mpfb[i]);
  const cam = new THREE.PerspectiveCamera(30, 900 / 700, 0.1, 50);
  const h = Math.max(top, 1.0);
  cam.position.set(0, h * 0.55, h * 3.4); cam.lookAt(0, h * 0.5, 0);
  r.render(scene, cam);
  document.getElementById('cap').textContent = caption + ' — worst vertex difference ' + worst.toFixed(3) + ' mm (tolerance 0.1 mm)';
  return worst;
};
</script></body></html>`;

describe.skipIf(!out || !dir)('phase report screenshots (needs MH_PACK_DIR, MH_SCREENSHOTS)', () => {
  it('renders MPFB vs RipplePose for 6 bodies (MH_SCREENSHOT_SET=phase3 for detail sliders)', async () => {
    const require = createRequire(import.meta.url);
    const { chromium } = require('playwright') as typeof import('playwright');
    const three = readFileSync('node_modules/three/build/three.module.js');
    const threeCore = readFileSync('node_modules/three/build/three.core.js');
    mkdirSync(out!, { recursive: true });
    const manifest = readManifest();
    const core = makeCore(dir!);
    const t = core.topology;
    const index = Array.from(t.index);
    const browser = await chromium.launch();
    try {
      for (const name of CASES) {
        const c = manifest.cases.find((x) => x.name === name)!;
        const fx = loadGroundedFixture(c, manifest.boneOrder.length);
        const details = (c.details ?? []).map(([section, category, side, value]) => ({ section, category, side, value }));
        const r = await core.compute({ macro: c.macro as unknown as MacroInfo, details });
        const ours = Array.from(r.positions);
        const mpfb = Array.from(t.renderToMh, (v) => [fx.vertices[v * 3]!, fx.vertices[v * 3 + 1]!, fx.vertices[v * 3 + 2]!]).flat();
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
        await page.route('http://render.local/**', (route) => {
          const u = route.request().url();
          if (u.endsWith('/three.module.js')) return route.fulfill({ body: three, contentType: 'text/javascript' });
          if (u.endsWith('/three.core.js')) return route.fulfill({ body: threeCore, contentType: 'text/javascript' });
          return route.fulfill({ body: PAGE, contentType: 'text/html' });
        });
        await page.goto('http://render.local/index.html');
        await page.waitForFunction(() => 'draw' in window);
        const caption = Object.entries(c.macro)
          .filter(([k, v]) => k !== 'race' && v !== 0.5)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ') || 'MakeHuman default body';
        const detailNote = c.details?.length ? ` + ${c.details.length} detail slider${c.details.length > 1 ? 's' : ''}` : '';
        const worst = await page.evaluate(
          ([a, b, i, cap]) => (window as unknown as { draw: (...x: unknown[]) => number }).draw(a, b, i, cap),
          [mpfb, ours, index, caption + detailNote] as const,
        );
        await page.screenshot({ path: join(out!, `${name}.png`) });
        writeFileSync(join(out!, `${name}.txt`), `${worst.toFixed(4)} mm\n`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }, 120_000);
});
