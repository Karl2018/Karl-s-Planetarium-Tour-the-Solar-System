import { defineConfig } from 'vite';
// Relative base: the built site works at a domain root or in a sub-folder such as GitHub Pages.
export default defineConfig({
  base: './',
  appType: 'mpa',
  json: { stringify: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
