import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';

/**
 * The MakeHuman files the first visit needs (base mesh, rig, weights, the neutral body's targets),
 * from public/mh/manifest.json written by scripts/mh-pack/install.ts. Precached with the app shell,
 * revisioned by their sha256. Without an installed pack (fresh clone) nothing is added; the app
 * then shows its load error instead of a figure.
 */
function makeHumanPrecache(): { url: string; revision: string }[] {
  const path = 'public/mh/manifest.json';
  if (!existsSync(path)) return [];
  const m = JSON.parse(readFileSync(path, 'utf8')) as { packId: string; files: Record<string, string>; precache: string[] };
  return [
    { url: 'mh/manifest.json', revision: m.packId },
    ...m.precache.map((p) => ({ url: `mh/${p}`, revision: m.files[p]! })),
  ];
}

export default defineConfig({
  base: '/RipplePose/',
  worker: { format: 'es' },
  plugins: [
    react(),
    VitePWA({
      // A new version waits for the person's Reload, so a session never swaps mid-pose.
      registerType: 'prompt',
      manifest: {
        id: '/RipplePose/',
        name: 'RipplePose',
        short_name: 'RipplePose',
        description: 'A 3D posing studio for artists.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#16171a',
        theme_color: '#16171a',
        scope: '/RipplePose/',
        start_url: '/RipplePose/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell (html, js, css, icons) plus the animal GLBs, the MakeHuman wardrobe
        // (models/wardrobe) and the manifests, and the MakeHuman first-load files, so every
        // built-in works offline.
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest}', 'models/**/*.glb', 'models/**/*.json', 'models/wardrobe/*.bin.gz', 'hdri/*.hdr'],
        // The rest of the MakeHuman pack is cached by the engine worker as it is fetched.
        globIgnores: ['mh/**'],
        additionalManifestEntries: makeHumanPrecache(),
        // packLoader adds ?v=<sha> to every pack URL; the precache is revisioned by the same sha.
        ignoreURLParametersMatching: [/^v$/, /^utm_/, /^fbclid$/],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // The first visit's worker takes control at once; later versions wait for Reload (prompt).
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'tests/unit/**/*.test.ts', 'tests/golden/**/*.test.ts'],
  },
});
