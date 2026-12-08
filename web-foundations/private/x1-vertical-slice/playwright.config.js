import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  // Two setups (Task 12d). `software`, the default and CI's: Chromium's software WebGL, which
  // the app refuses (@software checks that); the other tests use the test-only
  // ?allowSoftware=1 bypass and small fixture models. Tests that need a real frame rate
  // (the analyser is read once per drawn frame) are @gpu: they run only in the opt-in `gpu`
  // project (E2E_GPU=1, `npm run test:e2e:gpu`) on an accelerated GPU, and are skipped,
  // not weakened, elsewhere. The env reaches an NVIDIA PRIME GPU on Linux; elsewhere the
  // browser's own GPU is used.
  timeout: 60000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173/rust-wasm-music-visualizer/',
    browserName: 'chromium',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  projects: [
    // Headless Chromium's default WebGL is SwiftShader; the @software refusal test asserts the
    // renderer's name, so a runner whose default is a GPU fails there loudly instead of
    // passing for the wrong reason. (Forcing SwiftShader through ANGLE flags changed the frame
    // pacing and broke two timing-sensitive transport tests, so the default is kept.)
    { name: 'software', grepInvert: /@gpu/ },
    ...(process.env.E2E_GPU ? [{
      name: 'gpu',
      grepInvert: /@software/,
      use: { launchOptions: {
        args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl'],
        env: { ...process.env, __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia' },
      } },
    }] : []),
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/rust-wasm-music-visualizer/',
    env: { GITHUB_ACTIONS: 'true' },
    reuseExistingServer: false,
    timeout: 60000,
  },
});
