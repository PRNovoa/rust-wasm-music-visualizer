// Export the slides and the presenter guide to PDF with the app's Playwright Chromium.
// Usage (from this folder): node exportar.mjs
// Needs pandoc for the guide (Markdown → HTML) and `npm ci` in the app folder.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, posix } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../../web-foundations/private/x1-vertical-slice/');
const { chromium } = createRequire(app)('@playwright/test');

execFileSync('pandoc', ['-f', 'gfm', '-t', 'html5', '-s', '--css', 'guia.css', '--metadata', 'pagetitle=Night Sanctuary · Guía para presentar',
  '-V', 'lang=es', '-o', 'guia-presentacion.html', 'guia-presentacion.md'], { cwd: here });

// Links to other repository files would print as file:// paths of this machine: point them at the branch on GitHub.
const REPO = 'https://github.com/PRNovoa/rust-wasm-music-visualizer/blob/night-sanctuary/';
const guide = join(here, 'guia-presentacion.html');
writeFileSync(guide, readFileSync(guide, 'utf8').replace(/<a\s+href="(?!#|https?:)([^"]+)"/g, (_, rel) =>
  `<a href="${REPO}${posix.normalize(`docs/presentation/${rel}`)}"`));

const html = readFileSync(guide, 'utf8');
if (!html.includes('href="guia.css"') || /href="(?!#|https?:)/.test(html.replace('href="guia.css"', ''))) throw new Error('guide links: stylesheet must stay local, document links must be absolute');

const browser = await chromium.launch();
const page = await browser.newPage();
const open = async (file) => { await page.goto(pathToFileURL(join(here, file)).href); await page.evaluate(() => document.fonts.ready); };

await open('diapositivas.html');
await page.pdf({ path: join(here, 'diapositivas.pdf'), preferCSSPageSize: true, printBackground: true });

await open('guia-presentacion.html');
await page.pdf({
  path: join(here, 'guia-presentacion.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font-size:11pt;color:#44575a;padding:0 18mm;display:flex;justify-content:space-between;font-family:sans-serif"><span>Night Sanctuary · Guía para presentar</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>',
});
await browser.close();
console.log('diapositivas.pdf, guia-presentacion.pdf');
