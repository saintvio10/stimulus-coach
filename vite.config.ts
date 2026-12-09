import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    resolve: single ? { alias: { 'virtual:pwa-register': '/src/lib/pwa-stub.ts' } } : undefined,
    plugins: [
      react(),
      single
        ? viteSingleFile()
        : VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icon.svg', 'apple-touch-icon.png'],
            manifest: {
              name: 'Stimulus – Adaptiver Hypertrophie-Coach',
              short_name: 'Stimulus',
              description: 'Adaptive Trainingsplanung für Muskelaufbau',
              lang: 'de',
              theme_color: '#000000',
              background_color: '#000000',
              display: 'standalone',
              orientation: 'portrait',
              start_url: './',
              // Lange auf das App-Icon drücken → direkt zur Aktion
              shortcuts: [
                { name: 'Training starten', short_name: 'Training', url: './?a=train#training', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
                { name: 'Essen eintragen', short_name: 'Essen', url: './?a=food#ernaehrung', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
                { name: 'Gewicht eintragen', short_name: 'Gewicht', url: './?a=weight#fortschritt', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
              ],
              icons: [
                { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
                { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
              ],
            },
            workbox: {
              // Übungsbilder (webp, ~1,6 MB) gehören zum Offline-Paket: im Studio ohne Netz trotzdem sichtbar
              globPatterns: ['**/*.{js,css,html,svg,png,woff2,webp}'],
              globIgnores: ['videos/**'],
              maximumFileSizeToCacheInBytes: 5_000_000,
              runtimeCaching: [
                // Übungsvideos (zusammen ~18 MB): nach dem ersten Ansehen offline verfügbar, begrenzt; Range-Anfragen (iOS) werden aus dem Cache bedient
                {
                  urlPattern: ({ url }) => url.pathname.includes('/videos/') && url.pathname.endsWith('.mp4'),
                  handler: 'CacheFirst',
                  options: { cacheName: 'exercise-videos', rangeRequests: true, expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 180 }, cacheableResponse: { statuses: [200] } },
                },
                // Produktbilder von Open Food Facts: einmal gesehen → offline verfügbar
                {
                  urlPattern: /^https:\/\/images\.openfoodfacts\.(org|net)\//,
                  handler: 'CacheFirst',
                  options: { cacheName: 'off-images', expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } },
                },
                // Produktdaten: erst Netz, ohne Netz die letzte Antwort (Barcode/Suche offline wiederholbar)
                {
                  urlPattern: /^https:\/\/world\.openfoodfacts\.org\/(api|cgi)\//,
                  handler: 'NetworkFirst',
                  options: { cacheName: 'off-api', networkTimeoutSeconds: 6, expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 }, cacheableResponse: { statuses: [0, 200] } },
                },
              ],
            },
          }),
    ],
    build: single ? { outDir: 'dist-single', assetsInlineLimit: 100_000_000, cssCodeSplit: false } : { outDir: 'dist' },
  };
});
