import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/RipplePose/',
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
        // App shell (html, js, css, icons) plus the mannequin, animals and wardrobe (models/clothing,
        // models/hair) GLBs and their manifests, so every built-in works offline.
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest}', 'models/**/*.glb', 'models/**/*.json', 'hdri/*.hdr'],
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
