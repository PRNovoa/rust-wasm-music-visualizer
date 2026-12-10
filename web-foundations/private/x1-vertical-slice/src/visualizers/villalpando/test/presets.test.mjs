import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, DEFAULT_PRESET, preset, matchesPreset } from '../src/presets.js';

const WINDS = ['cierzo', 'solano', 'abrego', 'gallego'];
const SEASONS = ['sown', 'may', 'july', 'stubble'];

test('every mood stays inside the ranges of the controls it sets', () => {
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.ok(p.strength >= 0.5 && p.strength <= 5, `${name} strength`);
    assert.ok(p.smoothing >= 0.08 && p.smoothing <= 0.8, `${name} smoothing`);
    assert.ok(WINDS.includes(p.wind), `${name} wind`);
    assert.ok(SEASONS.includes(p.season), `${name} season`);
    assert.equal(typeof p.gusts, 'boolean');
    assert.equal(typeof p.pigeons, 'boolean');
    assert.ok(p.label && p.note, `${name} text`);
  }
});

test('the default mood is the field as it was first drawn, and unknown names fall back to it', () => {
  const p = preset(DEFAULT_PRESET);
  assert.deepEqual([p.strength, p.smoothing, p.wind, p.season], [3, 0.22, 'abrego', 'july']);
  assert.equal(preset('nope'), p);
  assert.equal(preset('__proto__'), p);
  assert.equal(preset(undefined), p);
});

test('moving a control makes the mood your own', () => {
  const current = { ...preset('tormenta') };
  assert.ok(matchesPreset('tormenta', current));
  current.strength = 3.2;
  assert.ok(!matchesPreset('tormenta', current));
  assert.ok(!matchesPreset('calma', { ...preset('calma'), gusts: true }));
});
