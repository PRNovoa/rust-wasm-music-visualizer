// Builds the Rust kernel for the browser and copies it to public/wasm.
// Plain Node instead of mkdir/cp so the same command works on Windows, macOS and Linux.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';

execFileSync('cargo', ['build', '--manifest-path', 'rust/Cargo.toml', '--target', 'wasm32-unknown-unknown', '--release'], { stdio: 'inherit' });
mkdirSync('public/wasm', { recursive: true });
copyFileSync('rust/target/wasm32-unknown-unknown/release/visualizer_kernel.wasm', 'public/wasm/visualizer_kernel.wasm');
console.log('Wasm kernel copied to public/wasm/visualizer_kernel.wasm');
