import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      filename: 'sw.js',

      manifest: {
        name: 'BoomLog',
        short_name: 'BoomLog',
        description: 'Spray records from the office to the cab: plan pesticide applications, run them offline in the cab, and file a record for every field.',
        start_url: '/',
        display: 'standalone',
        background_color: '#0f1f0f',
        theme_color: '#2a5c0f',
        orientation: 'portrait-primary',
        categories: ['agriculture', 'productivity'],
        icons: [
          { src: '/pwa-64x64.png',            sizes: '64x64',   type: 'image/png' },
          { src: '/pwa-192x192.png',           sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png',           sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },

      workbox: {
        // Precache all built JS/CSS/HTML — loads from device cache after first visit
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // iOS launch screens: one per device size, fetched by iOS itself — don't make
        // every phone download all of them.
        globIgnores: ['splash/**'],

        // Only cache tiles — API calls (Supabase, weather, ZIP) bypass the SW
        // entirely so they go direct to the network at full speed.
        // The app manages its own data sync via realtime + polling.
        runtimeCaching: [
          {
            // Photos and maps on tickets and scouting. A signed URL changes its token,
            // so the cache key drops the query: the same photo is downloaded once,
            // then shown from the phone, offline too.
            urlPattern: /\/storage\/v1\/object\/sign\/attachments\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'attachments',
              expiration: { maxEntries: 400, maxAgeSeconds: 90 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
              plugins: [{
                cacheKeyWillBeUsed: async ({ request }) => {
                  const u = new URL(request.url);
                  u.search = '';
                  return u.href;
                },
              }],
            },
          },
          {
            urlPattern: /arcgisonline\.com/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'esri-tiles',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },

      devOptions: { enabled: false },
    }),
  ],
})
