// Tests de lo que se ve al disparar (A2, decisiones 41 y 42): rayos láser y trazadoras instanciadas.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { TRACER_POOL, createWeapons } from '../weapons.js';

const guns = [new THREE.Vector3(-0.5, 2, 8), new THREE.Vector3(0.5, 2, 8)];
const target = new THREE.Vector3(0, 1, 0);
const make = () => { const scene = new THREE.Scene(); return { scene, weapons: createWeapons({ THREE, scene }) }; };
const resources = (scene) => { const set = new Set(); scene.traverse((o) => { if (o.geometry) set.add(o.geometry); if (o.material) set.add(o.material); }); return set.size; };

test('las geometrías y materiales se crean una sola vez, dispare lo que dispare', () => {
  const { scene, weapons } = make();
  const before = resources(scene);
  for (let i = 0; i < 100; i++) { weapons.fireLaser(guns, target, i % 2 === 0); weapons.spawnTracers(3, guns, target); weapons.update(1 / 60, false); }
  assert.equal(resources(scene), before);
  weapons.dispose();
});

test('el láser va de cada cañón al blanco y se apaga solo en unos 0,2 s', () => {
  const { weapons } = make();
  weapons.fireLaser(guns, target, true);
  weapons.update(0, false);
  const beams = weapons.beams;
  assert.equal(beams.length, 2);
  beams.forEach((beam, i) => {
    assert.ok(beam.visible);
    const mid = guns[i].clone().add(target).multiplyScalar(0.5);
    assert.ok(beam.position.distanceTo(mid) < 1e-6, 'centrado entre cañón y blanco');
    assert.ok(Math.abs(beam.scale.y - guns[i].distanceTo(target)) < 1e-6, 'largo = distancia');
  });
  for (let i = 0; i < 15; i++) weapons.update(1 / 60, false);
  assert.ok(beams.every((b) => !b.visible), 'apagado tras 0,25 s');
  weapons.dispose();
});

test('con destello el rayo es más grueso y brillante; con movimiento reducido, fino y sin destello', () => {
  const opacityOf = (flash, reduced) => { const { weapons } = make(); weapons.fireLaser(guns, target, flash); weapons.update(0, reduced); const b = weapons.beams[0]; const out = [b.material.opacity, b.scale.x]; weapons.dispose(); return out; };
  const [flashOpacity, flashWidth] = opacityOf(true, false);
  const [plainOpacity, plainWidth] = opacityOf(false, false);
  const [reducedOpacity, reducedWidth] = opacityOf(true, true);
  assert.ok(flashOpacity > plainOpacity && flashWidth > plainWidth);
  assert.ok(reducedOpacity <= plainOpacity && reducedWidth <= plainWidth, 'reducido: nunca destello');
});

test('las trazadoras viajan hacia el blanco y desaparecen al llegar; con movimiento reducido van más lentas', () => {
  const travelled = (reduced) => {
    const { weapons } = make();
    weapons.spawnTracers(1, guns, target);
    weapons.update(0, reduced);
    const start = weapons.tracerPosition(0).clone();
    weapons.update(0.05, reduced);
    const moved = weapons.tracerPosition(0).distanceTo(start);
    weapons.dispose();
    return moved;
  };
  const fast = travelled(false), slow = travelled(true);
  assert.ok(fast > 1 && slow < fast / 2, `normal ${fast}, reducido ${slow}`);
  const { weapons } = make();
  weapons.spawnTracers(2, guns, target);
  assert.equal(weapons.activeTracers, 2);
  for (let i = 0; i < 120; i++) weapons.update(1 / 60, false);
  assert.equal(weapons.activeTracers, 0, 'llegaron y se apagaron');
  weapons.dispose();
});

test('el cupo de trazadoras está limitado (sin crear objetos nuevos)', () => {
  const { weapons } = make();
  weapons.spawnTracers(1000, guns, target);
  assert.equal(weapons.activeTracers, TRACER_POOL);
  weapons.update(1 / 60, false);
  weapons.dispose();
});

test('dispose dos veces es seguro y quita todo de la escena', () => {
  const { scene, weapons } = make();
  weapons.fireLaser(guns, target, true);
  weapons.dispose();
  weapons.dispose();
  assert.equal(scene.children.length, 0);
  weapons.fireLaser(guns, target, true); // después de dispose no rompe
  weapons.update(1 / 60, false);
});

test('destello de impacto en el punto golpeado: más grande con destello, pequeño sin él o con movimiento reducido, y se apaga solo', () => {
  const sizeOf = (flash, reduced) => { const { weapons } = make(); weapons.impact(target, flash); weapons.update(0, reduced); const s = weapons.spark; const out = [s.visible, s.scale.x, s.position.distanceTo(target)]; weapons.dispose(); return out; };
  const [visible, big, where] = sizeOf(true, false);
  assert.ok(visible && where < 1e-9, 'en el punto golpeado');
  const [, small] = sizeOf(false, false);
  const [, reduced] = sizeOf(true, true);
  assert.ok(big > small && reduced <= small, `con destello ${big}, sin ${small}, reducido ${reduced}`);
  const { weapons } = make();
  weapons.impact(target, true);
  for (let i = 0; i < 20; i++) weapons.update(1 / 60, false);
  assert.equal(weapons.spark.visible, false);
  weapons.dispose();
});

test('A3: update devuelve cuántas trazadoras han llegado al blanco en ese frame (para el daño)', () => {
  const { weapons } = make();
  weapons.spawnTracers(3, guns, target);
  let arrived = 0;
  for (let i = 0; i < 120; i++) arrived += weapons.update(1 / 60, false);
  assert.equal(arrived, 3);
  assert.equal(weapons.update(1 / 60, false), 0, 'ninguna más');
  weapons.dispose();
  assert.equal(weapons.update(1 / 60, false), 0, 'tras dispose');
});
