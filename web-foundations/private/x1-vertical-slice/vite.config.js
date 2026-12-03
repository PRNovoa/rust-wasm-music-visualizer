import { dirname } from 'node:path';
import { defineConfig, loadEnv, searchForWorkspaceRoot } from 'vite';

export default defineConfig(({ mode }) => {
  // Dev only: serve a local copy of the professor's track from outside the project.
  const track = loadEnv(mode, process.cwd(), 'VITE_').VITE_LOCAL_TRACK;
  return {
    base: process.env.GITHUB_ACTIONS ? '/rust-wasm-music-visualizer/' : '/',
    server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), ...(track ? [dirname(track)] : [])] } },
  };
});
