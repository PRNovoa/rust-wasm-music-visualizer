// El campo como instrumento y el cielo del día: pruebas sin navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer, HAND_POINTS, GUSTS } from '../src/visualizers/campo-de-trigo.js';
import { sunAt, clockText, SOLAR_NOON } from '../src/visualizers/cielo.js';

const values = { lean: 0, ripple: 0, glow: 0.25, ripe: 1 };

function build() {
  const scene = new THREE.Scene();
  const features = { rms: 0, bass: 0, mid: 0, high: 0 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const wind = root.userData.wind;
  const frame = (motionTime, extra = {}) => visualizer.update({ values: { ...values, ...extra.values }, time: motionTime, motionTime, delta: 1 / 60, reducedMotion: false, ...extra });
  return { scene, visualizer, root, wind, frame };
}

test('the sun follows its real July path over Villalpando', () => {
  // Prediction checked against an almanac for Zamora in early July: sunrise about
  // 07:00 and sunset about 21:50 (summer time), sun due south at solar noon.
  const noon = sunAt(SOLAR_NOON);
  assert.ok(noon.elevation > 68 && noon.elevation < 71, `noon elevation ${noon.elevation}`);
  assert.ok(Math.abs(noon.azimuth - 180) < 0.5, 'due south at solar noon');
  assert.ok(sunAt(6.8).elevation < 0 && sunAt(7.3).elevation > 0, 'sunrise between 06:48 and 07:18');
  assert.ok(sunAt(21.6).elevation > 0 && sunAt(22.1).elevation < 0, 'sunset between 21:36 and 22:06');
  assert.ok(sunAt(8).azimuth < 90 && sunAt(21).azimuth > 270, 'rises north of east and sets north of west in summer');
  assert.ok(sunAt(2).elevation < -18, 'astronomical night after 02:00');
  // In the scene, -z is west: the evening sun is behind Villalpando.
  assert.ok(sunAt(21).direction[2] < -0.5);
  for (const bad of [NaN, Infinity, -5, 30]) {
    const sun = sunAt(bad);
    assert.ok(sun.direction.every(Number.isFinite), `finite sun for ${bad}`);
  }
  assert.equal(clockText(20.5), '20:30');
  assert.equal(clockText(24), '00:00');
  assert.equal(clockText(NaN), '20:30');
});

test('the sky turns to night: stars, moon and town lights come out, and go back by day', () => {
  const { root, frame, visualizer } = build();
  frame(1, { hour: 13 });
  assert.equal(visualizer.sky.night, 0);
  assert.equal(root.getObjectByName('Estrellas').visible, false);
  assert.equal(root.getObjectByName('Luces del pueblo').visible, false);
  frame(2, { hour: 1 });
  assert.equal(visualizer.sky.night, 1);
  assert.ok(root.getObjectByName('Estrellas').visible);
  assert.ok(root.getObjectByName('Luces del pueblo').visible);
  assert.ok(root.getObjectByName('Luna').visible, 'the full moon is up at 01:00');
  frame(3, { hour: 13 });
  assert.equal(visualizer.sky.night, 0);
  visualizer.dispose();
});

test('the hand parts the wheat and the touch fades away', () => {
  const { wind, frame, visualizer } = build();
  frame(10);
  visualizer.touch({ x: 2, z: 1, pressure: 1 });
  frame(10);
  const fresh = wind.uHand.value.find((p) => p.z > 0);
  assert.ok(fresh && Math.abs(fresh.x - 2) < 1e-9 && fresh.z > 0.5, 'a fresh touch pushes hard where the hand is');
  frame(13);
  assert.ok(wind.uHand.value.every((p) => p.z < 0.01), 'three seconds later the wheat is let go');
  // Bad input never reaches the shader.
  visualizer.touch({ x: NaN, z: 1, pressure: 1 });
  visualizer.touch({ x: 1, z: Infinity, pressure: 1 });
  frame(13);
  assert.ok(wind.uHand.value.every((p) => [p.x, p.y, p.z, p.w].every(Number.isFinite)));
  assert.equal(wind.uHand.value.length, HAND_POINTS);
  visualizer.dispose();
});

test('gusts start where they are told, are bounded, and reduced motion stops them', () => {
  const { wind, frame, visualizer } = build();
  frame(5);
  visualizer.gust({ strength: 3, direction: [1, 0] });
  const straight = wind.uGust.value[0];
  assert.equal(straight.z, 5, 'born at the current clock');
  assert.equal(straight.w, 1, 'strength is capped at 1');
  assert.ok(straight.x < 0, 'born upwind');
  visualizer.gust({ strength: 0.5, at: [3, -2] });
  assert.deepEqual([wind.uGust.value[1].x, wind.uGust.value[1].y, wind.uGustDir.value[1].z], [3, -2, 1]);
  visualizer.gust({ strength: 0 });
  visualizer.gust({ strength: NaN });
  assert.equal(wind.uGust.value[2].w, 0, 'no gust from silence or bad input');
  for (let i = 0; i < GUSTS + 2; i++) visualizer.gust({ strength: 0.5, direction: [0, 1] });
  assert.equal(wind.uGust.value.length, GUSTS, 'a fixed number of gusts, the oldest is replaced');
  frame(6, { reducedMotion: true });
  assert.ok(wind.uGust.value.every((g) => g.w === 0), 'reduced motion: no gusts');
  visualizer.dispose();
});

test('ripeness and the harvest reach the shader; the pigeons fly by day only and go home', () => {
  const { wind, frame, visualizer, root } = build();
  frame(1, { values: { ripe: 0.3, cut: false } });
  assert.equal(wind.uRipe.value, 0.3);
  assert.equal(wind.uCut.value, 0);
  frame(2, { values: { ripe: 7, cut: true } });
  assert.equal(wind.uRipe.value, 1);
  assert.equal(wind.uCut.value, 1);
  frame(3, { hour: 1 });
  assert.equal(visualizer.releasePigeons(), false, 'at night the pigeons sleep');
  frame(4, { hour: 12 });
  assert.equal(visualizer.releasePigeons(), true);
  frame(6, { hour: 12 });
  assert.ok(root.getObjectByName('Palomas').visible);
  assert.equal(visualizer.releasePigeons(), false, 'one flock at a time');
  frame(30, { hour: 12 });
  assert.equal(root.getObjectByName('Palomas').visible, false, 'home again');
  visualizer.dispose();
});
