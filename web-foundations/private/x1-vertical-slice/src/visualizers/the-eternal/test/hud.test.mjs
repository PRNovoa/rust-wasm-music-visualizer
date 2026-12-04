// Tests de la capa HUD de planetas, en Node (sin DOM ni WebGL).
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createHud, PLANET_KEYS } from '../hud.js';

const WIDTH = 1280;
const HEIGHT = 720;
const anchors = [
  { key: 'play', x: 640, y: 600, size: 84 },
  { key: 'track', x: 1150, y: 360, size: 64 },
  { key: 'settings', x: 130, y: 360, size: 64 },
  { key: 'info', x: 1200, y: 60, size: 64 },
];

function laidOut() {
  const hud = createHud({ THREE });
  hud.resize(WIDTH, HEIGHT);
  hud.layout(anchors);
  return hud;
}

/** Píxel de pantalla en el que se dibuja el centro de un planeta. */
function screenPixel(hud, key) {
  const ndc = hud.planets.get(key).position.clone().project(hud.camera);
  return { x: (ndc.x + 1) / 2 * WIDTH, y: (1 - ndc.y) / 2 * HEIGHT };
}

/** Diámetro en píxeles con el que se ve un planeta. */
function screenDiameter(hud, key) {
  const planet = hud.planets.get(key);
  const edge = planet.position.clone().add(new THREE.Vector3(0, planet.scale.y, 0)).project(hud.camera);
  const center = planet.position.clone().project(hud.camera);
  return (edge.y - center.y) / 2 * HEIGHT * 2;
}

test('hay un planeta por grupo: play, track, settings, info', () => {
  const hud = createHud({ THREE });
  assert.deepEqual(PLANET_KEYS, ['play', 'track', 'settings', 'info']);
  assert.deepEqual([...hud.planets.keys()], PLANET_KEYS);
  hud.dispose();
});

test('cada planeta se dibuja justo detrás de su botón y con su tamaño', () => {
  const hud = laidOut();
  for (const anchor of anchors) {
    const pixel = screenPixel(hud, anchor.key);
    assert.ok(Math.abs(pixel.x - anchor.x) < 0.5 && Math.abs(pixel.y - anchor.y) < 0.5, `${anchor.key}: ${pixel.x},${pixel.y}`);
    const diameter = screenDiameter(hud, anchor.key);
    assert.ok(diameter > anchor.size * 0.8 && diameter <= anchor.size, `${anchor.key}: diámetro ${diameter}`);
  }
  hud.dispose();
});

test('los planetas de los bordes se ven redondos, no estirados por la perspectiva', () => {
  const hud = laidOut();
  for (const anchor of anchors) {
    const planet = hud.planets.get(anchor.key);
    const toPixel = (offset) => {
      const ndc = planet.position.clone().add(offset).project(hud.camera);
      return { x: (ndc.x + 1) / 2 * WIDTH, y: (1 - ndc.y) / 2 * HEIGHT };
    };
    const r = planet.scale.x;
    const wide = toPixel(new THREE.Vector3(r, 0, 0)).x - toPixel(new THREE.Vector3(-r, 0, 0)).x;
    const tall = toPixel(new THREE.Vector3(0, -r, 0)).y - toPixel(new THREE.Vector3(0, r, 0)).y;
    // Con perspectiva, el ancho de lo que sobresale en profundidad (la esfera) crece fuera del eje.
    const deep = toPixel(new THREE.Vector3(0, 0, r)).x - toPixel(new THREE.Vector3(0, 0, -r)).x;
    assert.ok(Math.abs(wide - tall) < 0.5, `${anchor.key}: ${wide} × ${tall}`);
    assert.ok(Math.abs(deep) < 0.5, `${anchor.key}: la profundidad desplaza ${deep}px`);
  }
  hud.dispose();
});

test('al cambiar el tamaño de la ventana los planetas siguen a sus botones', () => {
  const hud = laidOut();
  hud.resize(390, 844);
  const narrow = [{ key: 'play', x: 195, y: 760, size: 72 }];
  hud.layout(narrow);
  const ndc = hud.planets.get('play').position.clone().project(hud.camera);
  assert.ok(Math.abs((ndc.x + 1) / 2 * 390 - 195) < 0.5 && Math.abs((1 - ndc.y) / 2 * 844 - 760) < 0.5);
  hud.dispose();
});

test('un planeta sin botón visible (anchor ausente o de tamaño 0) se oculta', () => {
  const hud = laidOut();
  hud.layout(anchors.filter((a) => a.key !== 'info').concat({ key: 'track', x: 0, y: 0, size: 0 }));
  assert.equal(hud.planets.get('info').visible, false);
  assert.equal(hud.planets.get('track').visible, false);
  assert.equal(hud.planets.get('play').visible, true);
  hud.dispose();
});

test('el brillo sigue a glow y un valor no finito vuelve al reposo', () => {
  const hud = laidOut();
  const material = hud.planets.get('track').material;
  hud.update({ glow: 2.5, motionTime: 0, delta: 0, reducedMotion: false });
  const bright = material.emissiveIntensity;
  hud.update({ glow: 0.2, motionTime: 0, delta: 0, reducedMotion: false });
  const rest = material.emissiveIntensity;
  assert.ok(bright > rest && rest > 0, `bright ${bright} rest ${rest}`);
  hud.update({ glow: Number.NaN, motionTime: 0, delta: 0, reducedMotion: false });
  assert.equal(material.emissiveIntensity, rest);
  hud.dispose();
});

test('giran despacio con motionTime, pero no con movimiento reducido, y nunca se mueven de sitio', () => {
  const hud = laidOut();
  const before = hud.planets.get('play').position.clone();
  hud.update({ glow: 0.2, motionTime: 5, delta: 1 / 60, reducedMotion: false });
  const spun = hud.planets.get('play').rotation.y;
  assert.ok(spun !== 0);
  assert.ok(hud.planets.get('play').position.equals(before));
  const still = laidOut();
  still.update({ glow: 0.2, motionTime: 5, delta: 1 / 60, reducedMotion: true });
  assert.equal(still.planets.get('play').rotation.y, 0);
  hud.dispose();
  still.dispose();
});

test('dispose dos veces es seguro y libera cada geometría y material una vez', () => {
  const hud = laidOut();
  const disposed = [];
  // Recursos únicos: la esfera es compartida por los cuatro planetas y se escucha una sola vez.
  const resources = new Set();
  hud.scene.traverse((o) => { if (o.geometry) resources.add(o.geometry); if (o.material) resources.add(o.material); });
  for (const resource of resources) resource.addEventListener('dispose', () => disposed.push(resource.uuid));
  hud.dispose();
  const count = disposed.length;
  hud.dispose();
  assert.ok(count >= 5, `liberados ${count}`);
  assert.equal(new Set(disposed).size, disposed.length, 'nada se libera dos veces');
  assert.equal(disposed.length, count);
});
