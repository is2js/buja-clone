import { defineConfig } from 'vite';
import { vworldDevProxy } from './scripts/vworld-dev-proxy.mjs';
import './scripts/build-opening-catchments.mjs';
export default defineConfig({
  base: './',
  plugins: [vworldDevProxy()],
  build: {rollupOptions: {input: ['index.html', 'opening-guide/index.html', 'opening-guide/help/index.html']}},
});
