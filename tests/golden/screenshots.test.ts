/*
 * Phase report pictures: MPFB's own body (the golden fixture, exported from Blender) next to the
 * RipplePose engine's body for the same sliders, drawn by the same renderer. The RipplePose figure
 * is tinted by its distance from MPFB's (grey = identical, red = 0.1 mm, the golden tolerance).
 *
 *   MH_PACK_DIR=<pack> MH_SCREENSHOTS=<out-dir> npx vitest run tests/golden/screenshots.test.ts
 * MH_SCREENSHOT_SET=phase3 / phase4 / phase5 / phase6 picks the detail sliders, the clothes, the poses or the faces.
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
// Phase 4: [{mpfb, ours, index, color, tol}] — the body (color null) plus garments, side by side
window.drawParts = (parts, caption) => {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(2); r.setSize(900, 700); document.body.appendChild(r.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(1, 2, 3); scene.add(sun);
  let worst = 0; let top = 0;
  for (const p of parts) {
    const base = new THREE.Color(p.color ?? 0xb8b3ad);
    for (const [pos, x, tint] of [[p.mpfb, -0.62, false], [p.ours, 0.62, true]]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(p.index);
      g.computeVertexNormals();
      const col = [];
      for (let i = 0; i < pos.length; i += 3) {
        let t = 0;
        if (tint) {
          const d = Math.hypot(p.ours[i] - p.mpfb[i], p.ours[i + 1] - p.mpfb[i + 1], p.ours[i + 2] - p.mpfb[i + 2]) * 1000;
          worst = Math.max(worst, d); t = Math.min(1, d / p.tol);
        }
        top = Math.max(top, pos[i + 1]);
        col.push(base.r + (0.9 - base.r) * t, base.g * (1 - t) + 0.1 * t, base.b * (1 - t) + 0.1 * t);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
      m.position.x = x; scene.add(m);
    }
  }
  scene.background = new THREE.Color(0x1d1e21);
  const cam = new THREE.PerspectiveCamera(30, 900 / 700, 0.1, 50);
  const h = Math.max(top, 1.0);
  cam.position.set(0, h * 0.55, h * 3.4); cam.lookAt(0, h * 0.5, 0);
  r.render(scene, cam);
  document.getElementById('cap').textContent = caption + ' — worst garment vertex difference ' + worst.toFixed(3) + ' mm (tolerance 0.5 mm)';
  return worst;
};
// Phase 5: MPFB's posed body vs ours for the same BVH pose, framed on the pose's own extent
window.drawPose = (mpfb, ours, index, tolMm, caption, minGap = 0.62) => {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(900, 700); document.body.appendChild(r.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(1, 2, 3); scene.add(sun);
  const box = new THREE.Box3().setFromArray(mpfb);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const dx = Math.max(minGap, size.x / 2 + 0.12 * minGap / 0.62);
  let worst = 0; const d = [];
  for (const [pos, x, tint] of [[mpfb, -dx, false], [ours, dx, true]]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const col = [];
    for (let i = 0; i < pos.length; i += 3) {
      let t = 0;
      if (tint) {
        const e = Math.hypot(ours[i] - mpfb[i], ours[i + 1] - mpfb[i + 1], ours[i + 2] - mpfb[i + 2]) * 1000;
        worst = Math.max(worst, e); d.push(e); t = Math.min(1, e / tolMm);
      }
      col.push(0.72 + (0.9 - 0.72) * t, 0.7 * (1 - t) + 0.1 * t, 0.68 * (1 - t) + 0.1 * t);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    m.position.set(x - c.x, 0, -c.z); scene.add(m);
  }
  scene.background = new THREE.Color(0x1d1e21);
  const cam = new THREE.PerspectiveCamera(30, 900 / 700, 0.1, 50);
  const span = Math.max(size.y + 0.25 * minGap / 0.62, (2 * dx + size.x) * 700 / 900, minGap / 0.62);
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(15)) * 1.05 + size.z / 2;
  cam.position.set(0, c.y + span * 0.12, dist); cam.lookAt(0, c.y, 0);
  r.render(scene, cam);
  d.sort((a, b) => a - b);
  const med = d[Math.floor(d.length / 2)];
  document.getElementById('cap').textContent = caption + ' — median ' + med.toFixed(1) + ' mm, worst ' + (tolMm < 1 ? worst.toFixed(4) : worst.toFixed(0)) + ' mm (red = ' + tolMm + ' mm)';
  return [med, worst];
};
</script></body></html>`;

const OUTFITS: Record<string, string[]> = {
  neutral: ['tee', 'pants', 'sneakers', 'short-wavy'],
  'gender-0': ['tank', 'tiered-skirt', 'flats', 'straight-bangs'],
  'gender-1': ['polo', 'cargo', 'boots', 'short-messy'],
  'age-0': ['tee', 'shorts', 'sneakers', 'messy-layers'],
  'x-old-female-maxweight-minmuscle': ['sweater', 'skirt', 'flats', 'strawberry-cloud'],
  'x-male-maxheight-maxmuscle-maxweight': ['jacket', 'pants', 'dress-shoes', 'hat'],
};
const COLORS: Record<string, number> = { top: 0x4a6fa5, bottom: 0x3b3f4a, shoes: 0x5a3b2a, hair: 0x3a2a1e, hat: 0x6b5a45 };

describe.skipIf(!out || !dir || process.env.MH_SCREENSHOT_SET !== 'phase4')('phase 4 report screenshots (needs MH_PACK_DIR, MH_SCREENSHOTS)', () => {
  it('renders MPFB vs RipplePose clothes on 6 bodies', async () => {
    const { gunzipSync } = await import('node:zlib');
    const { parseGarment } = await import('../../src/makehuman/garment');
    const { fitProxy } = await import('../../src/makehuman/proxy');
    const { calculateTargetStack } = await import('../../src/makehuman/macro');
    const { TargetEngine } = await import('../../src/makehuman/targets');
    const { parseBase, parseTarget, targetPath } = await import('../../src/makehuman/pack');
    const { FIXTURE_DIR } = await import('./lib');
    const require = createRequire(import.meta.url);
    const { chromium } = require('playwright') as typeof import('playwright');
    const three = readFileSync('node_modules/three/build/three.module.js');
    const threeCore = readFileSync('node_modules/three/build/three.core.js');
    mkdirSync(out!, { recursive: true });
    const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const meta = JSON.parse(gunzipSync(readFileSync(join(FIXTURE_DIR, 'clothes', 'clothes.json.gz'))).toString('utf8')) as {
      bodies: { name: string; macro: Record<string, unknown>; file: string }[];
      items: { id: string; vertices: number }[];
    };
    const garments = new Map(meta.items.map((it) => [it.id, parseGarment(ab(gunzipSync(readFileSync(`public/models/wardrobe/${it.id}.bin.gz`))))]));
    const engine = new TargetEngine(parseBase(ab(readFileSync(join(dir!, 'base.bin')))), async (name) => parseTarget(ab(gunzipSync(readFileSync(join(dir!, targetPath(name)))))));
    const core = makeCore(dir!);
    const t = core.topology;
    const manifest = readManifest();
    const browser = await chromium.launch();
    try {
      for (const [bodyName, outfit] of Object.entries(OUTFITS)) {
        const body = meta.bodies.find((b) => b.name === bodyName)!;
        await engine.apply(calculateTargetStack(body.macro as unknown as MacroInfo));
        const ours = engine.positions();
        const mpfbAll = new Float32Array(ab(gunzipSync(readFileSync(join(FIXTURE_DIR, 'clothes', body.file)))));
        const c = manifest.cases.find((x) => x.name === bodyName)!;
        const fx = loadGroundedFixture(c, manifest.boneOrder.length);
        // body: render triangles over hm08 vertices, minus those the outfit hides
        const hidden = new Set<number>();
        for (const id of outfit) for (const v of garments.get(id)!.deleteVerts) hidden.add(v);
        const index: number[] = [];
        for (let i = 0; i < t.index.length; i += 3) {
          const tri = [t.renderToMh[t.index[i]!]!, t.renderToMh[t.index[i + 1]!]!, t.renderToMh[t.index[i + 2]!]!];
          if (tri.some((v) => hidden.has(v) || v >= 13380)) continue;
          index.push(...tri);
        }
        const dy = c.lowestBodyY;
        const lift = (a: ArrayLike<number>) => Array.from(a, (v, i) => (i % 3 === 1 ? v - dy : v));
        const parts: { mpfb: number[]; ours: number[]; index: number[]; color: number | null; tol: number }[] = [
          { mpfb: Array.from(fx.vertices), ours: lift(ours), index, color: null, tol: 0.1 },
        ];
        let o = 0;
        const offsets = new Map<string, number>();
        for (const it of meta.items) {
          offsets.set(it.id, o);
          o += it.vertices * 3;
        }
        for (const id of outfit) {
          const g = garments.get(id)!;
          const start = offsets.get(id)!;
          parts.push({
            mpfb: lift(mpfbAll.subarray(start, start + g.vertexCount * 3)),
            ours: lift(fitProxy(g, ours)),
            index: Array.from(g.index),
            color: COLORS[g.header.slot] ?? 0x888888,
            tol: 0.5,
          });
        }
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
        await page.route('http://render.local/**', (route) => {
          const u = route.request().url();
          if (u.endsWith('/three.module.js')) return route.fulfill({ body: three, contentType: 'text/javascript' });
          if (u.endsWith('/three.core.js')) return route.fulfill({ body: threeCore, contentType: 'text/javascript' });
          return route.fulfill({ body: PAGE, contentType: 'text/html' });
        });
        await page.goto('http://render.local/index.html');
        await page.waitForFunction(() => 'drawParts' in window);
        const caption = `${bodyName}: ${outfit.join(', ')}`;
        const worst = await page.evaluate(
          ([p, cap]) => (window as unknown as { drawParts: (...x: unknown[]) => number }).drawParts(p, cap),
          [parts, caption] as const,
        );
        await page.screenshot({ path: join(out!, `${bodyName}.png`) });
        writeFileSync(join(out!, `${bodyName}.txt`), `${worst.toFixed(4)} mm\n`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }, 300_000);
});

describe.skipIf(!out || !dir || process.env.MH_SCREENSHOT_SET !== 'phase6')('phase 6 report screenshots (needs MH_PACK_DIR, MH_SCREENSHOTS)', () => {
  it('renders MPFB vs RipplePose faces for the 5 expression settings', async () => {
    const { gunzipSync } = await import('node:zlib');
    const { expressionFor } = await import('../../src/makehuman/face');
    const { FIXTURE_DIR } = await import('./lib');
    const require = createRequire(import.meta.url);
    const { chromium } = require('playwright') as typeof import('playwright');
    const three = readFileSync('node_modules/three/build/three.module.js');
    const threeCore = readFileSync('node_modules/three/build/three.core.js');
    mkdirSync(out!, { recursive: true });
    const meta = JSON.parse(readFileSync(join(FIXTURE_DIR, 'faces', 'faces.json'), 'utf8')) as { cases: { name: string; macro: MacroInfo; preset: 'smile'; amount: number; file: string }[] };
    const core = makeCore(dir!);
    const t = core.topology;
    const browser = await chromium.launch();
    const summary: string[] = [];
    try {
      for (const c of meta.cases) {
        const raw = gunzipSync(readFileSync(join(FIXTURE_DIR, 'faces', c.file)));
        const mpfb = Array.from(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)));
        const r = await core.compute({ macro: c.macro, details: [], expression: expressionFor(c.preset, c.amount) });
        const ours = Array.from(r.mhPositions);
        let top = 0;
        for (let i = 1; i < 13380 * 3; i += 3) top = Math.max(top, mpfb[i]!);
        // the head only: triangles over body vertices in the top 24 cm
        const index: number[] = [];
        for (let i = 0; i < t.index.length; i += 3) {
          const tri = [t.renderToMh[t.index[i]!]!, t.renderToMh[t.index[i + 1]!]!, t.renderToMh[t.index[i + 2]!]!];
          if (tri.every((v) => v < 13380 && mpfb[v * 3 + 1]! > top - 0.24)) index.push(...tri);
        }
        const used = new Set(index);
        // move unused vertices onto the head so the framing box is the head's
        const head = [mpfb[index[0]! * 3]!, mpfb[index[0]! * 3 + 1]!, mpfb[index[0]! * 3 + 2]!];
        const m2 = mpfb.slice();
        const o2 = ours.slice();
        for (let v = 0; v < mpfb.length / 3; v++) if (!used.has(v)) for (let k = 0; k < 3; k++) m2[v * 3 + k] = o2[v * 3 + k] = head[k]!;
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
        await page.route('http://render.local/**', (route) => {
          const u = route.request().url();
          if (u.endsWith('/three.module.js')) return route.fulfill({ body: three, contentType: 'text/javascript' });
          if (u.endsWith('/three.core.js')) return route.fulfill({ body: threeCore, contentType: 'text/javascript' });
          return route.fulfill({ body: PAGE, contentType: 'text/html' });
        });
        await page.goto('http://render.local/index.html');
        await page.waitForFunction(() => 'drawPose' in window);
        const caption = `${c.preset} at ${Math.round(c.amount * 100)}% (${c.name})`;
        const [, worst] = await page.evaluate(
          ([a, b, i, cap]) => (window as unknown as { drawPose: (...x: unknown[]) => [number, number] }).drawPose(a, b, i, 0.1, cap, 0.13),
          [m2, o2, index, caption] as const,
        );
        await page.screenshot({ path: join(out!, `${c.name}.png`) });
        summary.push(`${c.name}: worst ${worst.toFixed(4)} mm`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
    writeFileSync(join(out!, 'summary.txt'), summary.join('\n') + '\n');
  }, 300_000);
});

describe.skipIf(!out || !dir || process.env.MH_SCREENSHOT_SET !== 'phase5')('phase 5 report screenshots (needs MH_PACK_DIR, MH_SCREENSHOTS)', () => {
  it('renders MPFB vs RipplePose for the 20 poses with a posed MPFB body', async () => {
    const { gunzipSync } = await import('node:zlib');
    const { applyBody } = await import('../../src/character/applyBody');
    const { MANNEQUIN_RIG, createMannequinInstance, toBodyShape } = await import('../../src/character/mannequinAsset');
    const { DEFAULT_BODY } = await import('../../src/doc/defaults');
    const { bodyShapeKey } = await import('../../src/makehuman/body');
    const { makeNodeEngine } = await import('../helpers/mhEngine');
    const { FIXTURE_DIR } = await import('./lib');
    const THREE = await import('three');
    const require = createRequire(import.meta.url);
    const { chromium } = require('playwright') as typeof import('playwright');
    const three = readFileSync('node_modules/three/build/three.module.js');
    const threeCore = readFileSync('node_modules/three/build/three.core.js');
    mkdirSync(out!, { recursive: true });
    const meta = JSON.parse(readFileSync(join(FIXTURE_DIR, 'poses', 'poses.json'), 'utf8')) as { poses: { id: string; lowestY: number; mesh?: { file: string } }[] };
    const library = JSON.parse(readFileSync('src/poses/catalog/makehuman.json', 'utf8')) as { name: string; pose: Record<string, [number, number, number, number]>; rootOffset: [number, number, number]; source: { bvh: string; author: string } }[];
    const { engine } = await makeNodeEngine(dir!);
    const inst = createMannequinInstance(engine);
    const manifest = { ...MANNEQUIN_RIG, bones: { ...MANNEQUIN_RIG.bones } };
    const shape = toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral);
    const t = engine.topology;
    const index: number[] = [];
    for (let i = 0; i < t.index.length; i += 3) {
      const tri = [t.renderToMh[t.index[i]!]!, t.renderToMh[t.index[i + 1]!]!, t.renderToMh[t.index[i + 2]!]!];
      if (!tri.some((v) => v >= 13380)) index.push(...tri);
    }
    const v = new THREE.Vector3();
    const browser = await chromium.launch();
    const summary: string[] = [];
    try {
      for (const p of meta.poses.filter((x) => x.mesh)) {
        const lp = library.find((l) => l.source.bvh === p.id)!;
        const raw = gunzipSync(readFileSync(join(FIXTURE_DIR, 'poses', p.mesh!.file)));
        const mp = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
        const mpfb = Array.from(mp, (x, i) => (i % 3 === 1 ? x - p.lowestY : x));
        applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, lp.pose as never, lp.rootOffset, shape);
        inst.root.updateMatrixWorld(true);
        inst.skeleton.update();
        const ours = mpfb.slice();
        for (let i = 0; i < t.renderToMh.length; i++) {
          const m = t.renderToMh[i]!;
          if (m >= 13380) continue;
          inst.mesh.getVertexPosition(i, v).applyMatrix4(inst.mesh.matrixWorld);
          ours[m * 3] = v.x;
          ours[m * 3 + 1] = v.y;
          ours[m * 3 + 2] = v.z;
        }
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
        await page.route('http://render.local/**', (route) => {
          const u = route.request().url();
          if (u.endsWith('/three.module.js')) return route.fulfill({ body: three, contentType: 'text/javascript' });
          if (u.endsWith('/three.core.js')) return route.fulfill({ body: threeCore, contentType: 'text/javascript' });
          return route.fulfill({ body: PAGE, contentType: 'text/html' });
        });
        await page.goto('http://render.local/index.html');
        await page.waitForFunction(() => 'drawPose' in window);
        const caption = `${lp.name} (${lp.source.author})`;
        const [med, worst] = await page.evaluate(
          ([a, b, i, cap]) => (window as unknown as { drawPose: (...x: unknown[]) => [number, number] }).drawPose(a, b, i, 30, cap),
          [mpfb, ours, index, caption] as const,
        );
        await page.screenshot({ path: join(out!, `${p.id}.png`) });
        summary.push(`${p.id}: median ${med.toFixed(1)} mm, worst ${worst.toFixed(0)} mm`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
    writeFileSync(join(out!, 'summary.txt'), summary.join('\n') + '\n');
  }, 300_000);
});

describe.skipIf(!out || !dir || process.env.MH_SCREENSHOT_SET === 'phase4' || process.env.MH_SCREENSHOT_SET === 'phase5' || process.env.MH_SCREENSHOT_SET === 'phase6')('phase report screenshots (needs MH_PACK_DIR, MH_SCREENSHOTS)', () => {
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
