import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/rust_wasm_music_visualizer/' : '/',
});
