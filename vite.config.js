import { defineConfig } from 'vite';
import { vworldDevProxy } from './scripts/vworld-dev-proxy.mjs';
import './scripts/build-opening-catchments.mjs';
export default defineConfig({
  base: './',
  plugins: [vworldDevProxy()],
  // work/ holds complete Pages builds and downloaded data, sometimes hundreds of thousands of files.
  server: {watch: {ignored: ['**/work/**', '**/dist/**']}},
  build: {rollupOptions: {input: ['index.html', 'opening-guide/index.html', 'opening-guide/help/index.html', 'gimhae-guide/index.html', 'namhae-guide/index.html', 'clinic-location-study/index.html', 'opening-priority/index.html']}},
});
