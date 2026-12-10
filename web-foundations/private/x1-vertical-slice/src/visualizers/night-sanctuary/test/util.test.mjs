import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, trackLoads } from '../src/util.js';

test('time formatting tolerates unavailable metadata', () => {
  assert.equal(formatTime(Infinity), '0:00');
  assert.equal(formatTime(125.9), '2:05');
});

import { isSoftwareRenderer } from '../src/render.js';

test('unknown_renderer_name_does_not_prove_software', () => {
  for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 17.0.6, 256 bits)', 'Mesa softpipe', 'Microsoft Basic Render Driver', 'lavapipe']) assert.equal(isSoftwareRenderer(name), true, name);
  // Masked, empty, missing or hardware names never block a working context.
  for (const name of ['ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2060/PCIe/SSE2, OpenGL ES 3.2)',
    'Mesa Intel(R) UHD Graphics (CML GT2)', 'WebKit WebGL', 'Apple GPU', '', null, undefined]) assert.equal(isSoftwareRenderer(name), false, String(name));
});

test('waiting for metadata removes its listeners when cancelled, timed out or disposed', async () => {
  const { AudioTransport } = await import('../src/audio.js');
  const listeners = new Set();
  globalThis.Audio = class extends EventTarget {
    constructor() { super(); this.duration = NaN; this.paused = true; }
    addEventListener(type, fn, options) {
      super.addEventListener(type, fn, options);
      const entry = { type };
      listeners.add(entry);
      options?.signal?.addEventListener('abort', () => listeners.delete(entry), { once: true });
    }
    pause() {} load() {} removeAttribute() {}
  };
  try {
    const transport = new AudioTransport({ fixtureUrl: 'fixture.wav' });
    const base = listeners.size;
    // Metadata arrives: the duration resolves, and its listeners go.
    const arriving = transport.whenDuration(new AbortController().signal);
    transport.audio.duration = 30;
    transport.audio.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(await arriving, 30);
    assert.equal(listeners.size, base, 'gone after success');
    transport.audio.duration = NaN;
    const newer = new AbortController();
    const cancelled = transport.whenDuration(newer.signal);
    assert.equal(listeners.size, base + 2);
    newer.abort();
    await assert.rejects(cancelled, /no duration/);
    assert.equal(listeners.size, base, 'a newer song removes them');
    await assert.rejects(transport.whenDuration(AbortSignal.timeout(10)), /no duration/);
    assert.equal(listeners.size, base, 'a deadline removes them');
    const pending = transport.whenDuration();
    transport.dispose();
    await assert.rejects(pending, /no duration/);
    assert.equal(listeners.size, 0, 'dispose removes every listener');
  } finally {
    delete globalThis.Audio;
  }
});

test('the decoder is freed only after every load really ends, late ones included', async () => {
  let idle = 0;
  const gates = [];
  const load = trackLoads(() => new Promise((resolve, reject) => gates.push({ resolve, reject })), () => idle++);
  load('forest').catch(() => {});
  load('titania').catch(() => {});
  gates[0].reject(Error('404'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(idle, 0, 'Titania still decodes (past the scene\'s deadline, say)');
  gates[1].resolve({});
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(idle, 1);
});
