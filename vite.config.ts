import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app under /<repo>/; the deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  resolve: {
    // pdfjs-dist v6's modern build uses ES2025/2026 APIs (e.g. Math.sumPrecise)
    // missing in Safari/iPadOS, which silently breaks embedded font parsing.
    alias: [{ find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' }],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // globPatterns below already covers public/icons; don't list them twice.
      includeManifestIcons: false,
      manifest: {
        name: 'Крестик',
        short_name: 'Крестик',
        description: 'Схемы для вышивки крестиком: отметки вышитого прямо на схеме',
        lang: 'ru',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        theme_color: '#ffffff',
        background_color: '#fafaf9',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/apple-touch-icon-180.png', sizes: '180x180', type: 'image/png' },
        ],
      },
      workbox: {
        // Everything the build emits, including the parse worker (pdf.js runs inside it).
        // The plugin adds manifest.webmanifest itself.
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,ico,wasm,bcmap,pfb,ttf,json}'],
        // The parse worker chunk is ~1.6 MB, close to workbox's 2 MiB default.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
