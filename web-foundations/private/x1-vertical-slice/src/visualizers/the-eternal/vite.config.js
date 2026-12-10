// Config de Vite propia de The Eternal (decisión 2): root = esta carpeta.
// Dev:   npx vite --config src/visualizers/the-eternal/vite.config.js
// Build: npx vite build --config src/visualizers/the-eternal/vite.config.js  → the-eternal/dist/
// Antes: node src/visualizers/the-eternal/scripts/build-wasm.mjs (genera wasm/the_eternal_kernel.wasm).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const wasm = fileURLToPath(new URL('./wasm/the_eternal_kernel.wasm', import.meta.url));

// Sin el .wasm, main.js no puede importarlo: mejor un error legible al arrancar que uno críptico de Vite.
if (!existsSync(wasm)) {
  throw new Error('Falta wasm/the_eternal_kernel.wasm. Ejecuta: node src/visualizers/the-eternal/scripts/build-wasm.mjs');
}

export default defineConfig({
  root,
  base: './',
  // Los audios del host se importan con ?url desde ../../../public; no uso su carpeta public/.
  publicDir: false,
  build: { outDir: 'dist', emptyOutDir: true },
});
