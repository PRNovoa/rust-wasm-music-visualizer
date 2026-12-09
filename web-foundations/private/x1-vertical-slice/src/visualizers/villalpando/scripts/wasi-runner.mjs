// Runs a Rust test binary compiled for wasm32-wasip1 inside Node's WASI.
// Cargo calls it as: node scripts/wasi-runner.mjs <test.wasm> [libtest arguments]
// Why: on machines where native test executables cannot run (for example, Windows
// application control blocking unsigned .exe files), the same Rust tests still run
// inside Node. The exit code is the test result, so a failing test fails the command.
import { readFile } from 'node:fs/promises';
import { WASI } from 'node:wasi';

const [wasmPath, ...args] = process.argv.slice(2);
const wasi = new WASI({ version: 'preview1', args: [wasmPath, ...args], env: {}, returnOnExit: true });
const module = await WebAssembly.compile(await readFile(wasmPath));
const instance = await WebAssembly.instantiate(module, wasi.getImportObject());
process.exitCode = wasi.start(instance);
