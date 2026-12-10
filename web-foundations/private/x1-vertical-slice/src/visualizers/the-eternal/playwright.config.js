// Playwright para MI página (copia adaptada de playwright.config.js del host, que solo prueba la suya).
// Uso, desde web-foundations/private/x1-vertical-slice:
//   npx playwright test --config src/visualizers/the-eternal/playwright.config.js
// El servidor compila mi kernel, construye mi página y la sirve en el puerto 4174 (el host usa el 4173).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  timeout: 60000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4174/',
    browserName: 'chromium',
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // cwd = esta carpeta (la del archivo de configuración).
    command: 'node scripts/build-wasm.mjs && npx vite build --config vite.config.js && npx vite preview --config vite.config.js --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174/',
    reuseExistingServer: false,
    timeout: 120000,
  },
});
