import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { instantiateKernel } from '../src/kernel.ts';

const compiled = new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url);

test('the compiled kernel exposes every function the garden calls', async () => {
	const kernel = await instantiateKernel(await readFile(compiled));
	assert.equal(kernel.bend_target(1), 1);
	assert.equal(kernel.smooth(0, 0, 1 / 60, 0.22), 0);
	assert.equal(kernel.spring_position(0, 0, 0, 1 / 60, 0.8, 0.25), 0);
	assert.equal(kernel.spring_velocity(0, 0, 0, 1 / 60, 0.8, 0.25), 0);
});

test('a module without the expected exports is rejected by name', async () => {
	// The smallest valid WebAssembly module: magic number and version, no exports.
	const empty = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
	await assert.rejects(instantiateKernel(empty), /Missing kernel export: smooth/);
});

test('bytes that are not WebAssembly are rejected', async () => {
	await assert.rejects(instantiateKernel(new Uint8Array([1, 2, 3, 4])));
});
