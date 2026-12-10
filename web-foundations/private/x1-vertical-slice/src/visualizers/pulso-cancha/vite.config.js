import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/rust-wasm-music-visualizer/' : '/',
  build: {
    // Three.js core module is ~704 kB minified (~180 kB gzip) as a single upstream ES module.
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/examples')) return 'three-addons';
          if (id.includes('node_modules/three')) return 'three-core';
        },
      },
    },
  },
});
