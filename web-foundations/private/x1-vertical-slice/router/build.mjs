// Builds every visualizer listed in visualizers.json into router/dist/<slug>/
// with a relative base, and copies the router page next to them.
// Usage (from web-foundations/private/x1-vertical-slice): node router/build.mjs [slug ...]
// On Windows, run it from Git Bash: the visualizers' build:wasm scripts use mkdir -p and cp.
import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const router = dirname(fileURLToPath(import.meta.url));
const x1 = join(router, '..');
const dist = join(router, 'dist');
const visualizers = JSON.parse(readFileSync(join(router, 'visualizers.json'), 'utf8'));
const only = process.argv.slice(2);

function run(command, cwd) {
  console.log(`\n[${cwd.replace(x1, 'x1')}] ${command}`);
  execSync(command, { cwd, stdio: 'inherit' });
}

// pnpm folders run the exact version named in their package.json ("packageManager").
function packageManager(cwd, build) {
  if (build !== 'pnpm') return 'npm';
  const { packageManager: pinned = 'pnpm' } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  // pnpm ignores npm_config_script_shell from the environment, so pass it on.
  const shell = process.env.npm_config_script_shell;
  return `npx --yes ${pinned.split('+')[0]}${shell ? ` --config.script-shell=${shell}` : ''}`;
}

function install(cwd, manager) {
  if (existsSync(join(cwd, 'node_modules'))) return;
  run(manager === 'npm' ? 'npm ci' : `${manager} install --frozen-lockfile`, cwd);
}

function viteBuild(cwd, out, extra = '') {
  run(`npx vite build ${extra} --base ./ --outDir "${out}" --emptyOutDir`, cwd);
}

mkdirSync(dist, { recursive: true });
const failed = [];

for (const v of visualizers) {
  if (only.length && !only.includes(v.slug)) continue;
  const out = join(dist, v.slug);
  try {
    if (v.build === 'root') {
      install(x1, 'npm');
      run('npm run build:wasm', x1);
      viteBuild(x1, out);
    } else if (v.build === 'the-eternal') {
      install(x1, 'npm');
      run('node src/visualizers/the-eternal/scripts/build-wasm.mjs', x1);
      viteBuild(x1, out, '--config src/visualizers/the-eternal/vite.config.js');
    } else {
      const cwd = join(x1, 'src', 'visualizers', v.slug);
      const manager = packageManager(cwd, v.build);
      install(cwd, manager);
      run(`${manager} run build:wasm`, cwd);
      viteBuild(cwd, out);
    }
  } catch {
    failed.push(v.slug);
  }
}

copyFileSync(join(router, 'index.html'), join(dist, 'index.html'));
copyFileSync(join(router, 'visualizers.json'), join(dist, 'visualizers.json'));
cpSync(join(router, 'thumbs'), join(dist, 'thumbs'), { recursive: true });

if (failed.length) {
  console.error(`\nCould not build: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nRouter ready in ${dist}`);
