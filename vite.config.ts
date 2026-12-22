import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const siteUrl = JSON.parse(readFileSync('site.config.json', 'utf8')).siteUrl.replace(/\/$/, '');

// Relative base: the built site works at a domain root or in a sub-folder such as GitHub Pages.
export default defineConfig({
  base: './',
  appType: 'mpa',
  plugins: [{ name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl) }],
  json: { stringify: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
