// Vite builds the React app in /client.
// In development it forwards /api and /ws to the Node server on port 3000.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  root: 'client',
  plugins: [
    react(),
    // Bonus: installable app (PWA). The service worker caches the app and the
    // latest match/scorecard data, so the scorecard still opens offline.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Krikbuzz Live',
        short_name: 'Krikbuzz',
        description: 'Live cricket match centre with AI commentary',
        theme_color: '#0b6e4f',
        background_color: '#f4f6f5',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // Our own code for push notifications (client/public/push-handler.js).
        importScripts: ['push-handler.js'],
        navigateFallbackDenylist: [/^\/api/, /^\/ws/],
        runtimeCaching: [
          {
            // Try the network first; if offline, use the last saved answer.
            urlPattern: ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/api/matches'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'match-data',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 30 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
