import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// BASE_PATH lets the same build serve from a sub-path (GitHub Pages:
// /capivara-rica/) or from the root of a custom domain (Cloudflare Pages: /).
const base = `/${(process.env.BASE_PATH ?? '/').replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');

/**
 * The game reads only `value` from data/<country>/*.json. Sources and notes stay in the
 * repository, where check-data.ts needs them, instead of travelling to every player's phone.
 */
const leanParams = {
  name: 'lean-params',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\/data\/[a-z]{2}\/[^/]+\.json$/.test(id)) return null;
    const file = JSON.parse(code) as { params: Record<string, { value: number }> };
    const params = Object.fromEntries(Object.entries(file.params).map(([key, { value }]) => [key, { value }]));
    return { code: JSON.stringify({ ...file, params }), map: null };
  },
};

export default defineConfig({
  base,
  plugins: [
    leanParams,
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'icon-192.png', 'icon-512.png', 'capi/*.webp'],
      manifest: {
        name: 'Capivara Rica',
        short_name: 'Capivara Rica',
        description:
          'Uma vida inteira em 15 minutos: juros compostos, cartão, parcelamento e carreira.',
        lang: 'pt-BR',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f6f1e7',
        theme_color: '#2f6f4e',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // Everything is static; cache it all so the game works offline.
        globPatterns: ['**/*.{js,css,html,svg,png,webp,json,woff2}'],
      },
    }),
  ],
  resolve: {
    alias: {
      $engine: fileURLToPath(new URL('./src/engine', import.meta.url)),
      $ui: fileURLToPath(new URL('./src/ui', import.meta.url)),
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      $data: fileURLToPath(new URL('./data', import.meta.url)),
      $content: fileURLToPath(new URL('./content', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
