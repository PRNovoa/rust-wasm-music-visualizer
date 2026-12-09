// Tests de la mega explosión (A2, decisión 57): chispas, onda expansiva, núcleo y sacudida de cámara.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { EXPLOSION, createExplosion } from '../explosion.js';

const center = new THREE.Vector3(0, 1, 0);
const make = () => { const scene = new THREE.Scene(); return { scene, boom: createExplosion({ THREE, scene }) }; };
const run = (boom, seconds, reducedMotion = false) => { for (let i = 0; i < Math.round(seconds * 60); i++) boom.update(1 / 60, reducedMotion); };

test('en reposo no se ve nada', () => {
  const { boom } = make();
  run(boom, 0.5);
  assert.equal(boom.activeParticles, 0);
  assert.equal(boom.ring.visible, false);
  assert.equal(boom.core.visible, false);
  boom.dispose();
});

test('masiva: cientos de chispas, onda expansiva y núcleo, todo desde el punto de la explosión', () => {
  const { boom } = make();
  boom.trigger(center, false);
  boom.update(0, false);
  assert.ok(boom.activeParticles >= 300, `chispas: ${boom.activeParticles}`);
  assert.ok(boom.ring.visible && boom.core.visible);
  assert.ok(boom.ring.position.distanceTo(center) < 1e-9 && boom.core.position.distanceTo(center) < 1e-9);
  boom.dispose();
});

test('las chispas salen hacia fuera, la onda crece y todo se apaga solo', () => {
  const { boom } = make();
  boom.trigger(center, false);
  boom.update(0, false);
  const spread0 = boom.meanDistance(center);
  const ring0 = boom.ring.scale.x;
  run(boom, 0.5);
  assert.ok(boom.meanDistance(center) > spread0 + 1, `se abren: ${spread0} → ${boom.meanDistance(center)}`);
  assert.ok(boom.ring.scale.x > ring0 * 3, 'la onda crece');
  run(boom, EXPLOSION.seconds);
  assert.equal(boom.activeParticles, 0);
  assert.ok(!boom.ring.visible && !boom.core.visible, 'todo apagado');
});

test('seguridad: el núcleo nunca llena la pantalla (radio máximo acotado) y la sacudida es corta y pequeña', () => {
  const { boom } = make();
  boom.trigger(center, false);
  let maxCore = 0, maxShake = 0;
  const offset = new THREE.Vector3();
  for (let i = 0; i < 120; i++) {
    boom.update(1 / 60, false);
    if (boom.core.visible) maxCore = Math.max(maxCore, boom.core.scale.x);
    maxShake = Math.max(maxShake, boom.shake(offset).length());
  }
  assert.ok(maxCore <= EXPLOSION.coreMaxRadius + 1e-9, `núcleo ${maxCore}`);
  assert.ok(maxShake > 0.02 && maxShake <= EXPLOSION.shakeMax + 1e-9, `sacudida ${maxShake}`);
  assert.equal(boom.shake(offset).length(), 0, 'la sacudida termina');
  boom.dispose();
});

test('movimiento reducido: muchas menos chispas, sin sacudida y núcleo más suave', () => {
  const { boom } = make();
  boom.trigger(center, true);
  boom.update(0, true);
  assert.ok(boom.activeParticles <= EXPLOSION.particles * 0.25, `chispas: ${boom.activeParticles}`);
  assert.equal(boom.shake(new THREE.Vector3()).length(), 0);
  assert.ok(boom.core.material.opacity <= 0.5);
  boom.dispose();
});

test('repetible: la misma explosión dibuja las mismas chispas', () => {
  const positions = () => { const { boom } = make(); boom.trigger(center, false); run(boom, 0.3); const p = boom.particlePosition(7).toArray(); boom.dispose(); return p; };
  assert.deepEqual(positions(), positions());
});

test('recursos creados una sola vez y dispose doble seguro', () => {
  const { scene, boom } = make();
  const count = () => { const set = new Set(); scene.traverse((o) => { if (o.geometry) set.add(o.geometry); if (o.material) set.add(o.material); }); return set.size; };
  const before = count();
  for (let i = 0; i < 5; i++) { boom.trigger(center, false); run(boom, 0.2); }
  assert.equal(count(), before);
  boom.dispose();
  boom.dispose();
  assert.equal(scene.children.length, 0);
  boom.trigger(center, false);
  boom.update(1 / 60, false);
});

test('A3 calidad: setQuality(0,5) lanza la mitad de las chispas (y se combina con movimiento reducido)', () => {
  const { boom } = make();
  boom.setQuality(0.5);
  boom.trigger(center, false);
  run(boom, 0.05);
  assert.equal(boom.activeParticles, Math.floor(EXPLOSION.particles * 0.5));
  boom.trigger(center, true);
  run(boom, 0.05, true);
  assert.equal(boom.activeParticles, Math.floor(EXPLOSION.particles * 0.25 * 0.5));
  boom.setQuality(Number.NaN);
  boom.trigger(center, false);
  run(boom, 0.05);
  assert.equal(boom.activeParticles, EXPLOSION.particles, 'NaN = todas');
  boom.dispose();
});
