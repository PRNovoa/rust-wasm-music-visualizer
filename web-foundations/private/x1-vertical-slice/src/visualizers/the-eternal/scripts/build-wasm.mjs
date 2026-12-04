// Compila MI crate a WebAssembly y deja el binario en the-eternal/wasm/.
// Equivale al script build:wasm del host, sin tocar package.json ni public/.
// Uso (desde cualquier carpeta): node src/visualizers/the-eternal/scripts/build-wasm.mjs
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const manifest = here('../rust/Cargo.toml');
const built = here('../rust/target/wasm32-unknown-unknown/release/the_eternal_kernel.wasm');
const output = here('../wasm/the_eternal_kernel.wasm');

try {
  execFileSync('cargo', ['build', '--manifest-path', manifest, '--target', 'wasm32-unknown-unknown', '--release'], { stdio: 'inherit' });
} catch (error) {
  console.error(`No se pudo compilar el kernel (${error.code ?? error.status}). ¿Está instalado Rust con el target wasm32-unknown-unknown?`);
  process.exit(1);
}
mkdirSync(here('../wasm'), { recursive: true });
copyFileSync(built, output);
console.log(`Wasm listo: ${output}`);
