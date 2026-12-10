// Tests de la extracción de los planetas (A3, decisión 60): las islas esféricas de la malla con skin pasan a
// ser mallas propias pegadas a su hueso, EXACTAMENTE en el mismo sitio, y el cuerpo pierde solo esos triángulos.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dockPlanet, extractPlanets, homeWorld, releasePlanet } from '../planets.js';

/**
 * Criatura falsa como la real: malla con skin 'Object_168' = un cuerpo alargado (hueso 0) + 2 planetas
 * esféricos (hueso 1, la "cabeza"). La cabeza está girada y desplazada: no es la pose de reposo.
 */
function fakeCreature() {
  const withSkin = (geometry, bone) => {
    const g = geometry.toNonIndexed();
    const n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? bone : 0)), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    return g;
  };
  const body = withSkin(new THREE.BoxGeometry(0.4, 3, 0.4, 2, 6, 2), 0);
  const planetA = withSkin(new THREE.SphereGeometry(0.1, 12, 8).translate(0.5, 1.8, 0), 1);
  const planetB = withSkin(new THREE.SphereGeometry(0.06, 12, 8).translate(-0.4, 2.1, 0.2), 1);
  const geometry = mergeGeometries([body, planetA, planetB]);
  const indices = Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
  geometry.setIndex(indices);

  const root = new THREE.Bone(); root.name = 'root';
  const head = new THREE.Bone(); head.name = 'Head_1_0523';
  head.position.set(0, 1.5, 0);
  root.add(head);
  const material = new THREE.MeshBasicMaterial({ name: 'TT_checker_512x512_UV_GRID' });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'Object_168';
  const model = new THREE.Group();
  model.add(root, mesh);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([root, head]));
  // Pose distinta de la de reposo: la cabeza gira y se mueve.
  head.rotation.set(0.3, 0.7, -0.2);
  head.position.set(0.1, 1.6, 0.05);
  model.updateMatrixWorld(true);
  return { model, mesh, head, triangles: geometry.index.count / 3, planetTriangles: (planetA.attributes.position.count + planetB.attributes.position.count) / 3 };
}

/** Posiciones en el mundo de todos los vértices de las islas de planeta, tal y como las dibuja el skin. */
function skinnedPlanetVertices(mesh) {
  const out = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    if (mesh.geometry.attributes.skinIndex.getX(i) !== 1) continue;
    mesh.getVertexPosition(i, v); // aplica el skin
    out.push(mesh.localToWorld(v.clone()));
  }
  return out;
}

const worldVertices = (planet) => {
  planet.updateWorldMatrix(true, false);
  const p = planet.geometry.attributes.position;
  return Array.from({ length: p.count }, (_, i) => planet.localToWorld(new THREE.Vector3().fromBufferAttribute(p, i)));
};

test('encuentra solo los planetas (islas esféricas), no el cuerpo', () => {
  const { model } = fakeCreature();
  const planets = extractPlanets(THREE, model);
  assert.equal(planets.length, 2);
  for (const planet of planets) assert.equal(planet.bone.name, 'Head_1_0523', 'pegado a su hueso dominante');
});

test('en su sitio EXACTO: cada vértice del planeta queda donde lo dibujaba el skin (también en una pose girada)', () => {
  const { model, mesh } = fakeCreature();
  const before = skinnedPlanetVertices(mesh);
  const planets = extractPlanets(THREE, model);
  const after = planets.flatMap((p) => worldVertices(p.mesh));
  assert.equal(after.length, before.length);
  const unmatched = before.filter((b) => !after.some((a) => a.distanceTo(b) < 1e-5));
  assert.equal(unmatched.length, 0, `${unmatched.length} vértices desplazados`);
});

test('después siguen a la cabeza como antes: si el hueso se mueve, van exactamente donde iría el skin', () => {
  const { model, mesh, head } = fakeCreature();
  const reference = mesh.clone(); // copia con la geometría original, para comparar
  reference.geometry = mesh.geometry.clone();
  reference.bind(mesh.skeleton, mesh.bindMatrix);
  const planets = extractPlanets(THREE, model);
  head.rotation.set(-0.5, 1.2, 0.4);
  head.position.set(-0.2, 1.4, 0.3);
  model.updateMatrixWorld(true);
  const expected = skinnedPlanetVertices(reference);
  const got = planets.flatMap((p) => worldVertices(p.mesh));
  const off = expected.filter((e) => !got.some((g) => g.distanceTo(e) < 1e-5));
  assert.equal(off.length, 0, `${off.length} vértices no siguen a la cabeza`);
});

test('el cuerpo pierde exactamente los triángulos de los planetas y nada más', () => {
  const { model, mesh, triangles, planetTriangles } = fakeCreature();
  extractPlanets(THREE, model);
  assert.equal(mesh.geometry.index.count / 3, triangles - planetTriangles);
});

test('los planetas usan el mismo material que el cuerpo (el brillo y el rojo de la furia les afectan igual)', () => {
  const { model, mesh } = fakeCreature();
  for (const planet of extractPlanets(THREE, model)) assert.equal(planet.mesh.material, mesh.material);
});

test('guardan su sitio de casa (para volver tras lanzarlos) y un radio para los impactos', () => {
  const { model } = fakeCreature();
  const planets = extractPlanets(THREE, model);
  for (const planet of planets) {
    assert.ok(planet.home.position.isVector3 && planet.home.quaternion.isQuaternion);
    assert.ok(planet.mesh.position.equals(planet.home.position));
    assert.ok(planet.radius > 0.03 && planet.radius < 0.2, `radio ${planet.radius}`);
  }
});

test('sin la malla Object_168 (u otro modelo) no hay planetas y no rompe', () => {
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  assert.deepEqual(extractPlanets(THREE, model), []);
});

test('funciona aunque el grupo de la criatura se haya escalado y movido sin recalcular sus matrices (como al cargar)', () => {
  const { model } = fakeCreature();
  const creature = new THREE.Group();
  const scene = new THREE.Scene();
  scene.add(creature);
  creature.add(model);
  creature.scale.setScalar(0.5); // como placeCreature: se cambia la escala y la posición…
  creature.position.set(0.3, -0.4, 0.2); // …pero nadie recalcula las matrices antes de extraer
  const planets = extractPlanets(THREE, model);
  scene.updateMatrixWorld(true);
  const worst = Math.max(...planets.map((p) => p.drift()));
  assert.ok(worst < 1e-5, `desvío ${worst}`);
});

test('soltar (release) no lo mueve: queda en el mundo en el mismo sitio y con el mismo tamaño', () => {
  const { model } = fakeCreature();
  const scene = new THREE.Scene();
  scene.add(model);
  const [planet] = extractPlanets(THREE, model);
  const before = worldVertices(planet.mesh);
  releasePlanet(planet, scene);
  assert.equal(planet.mesh.parent, scene);
  const after = worldVertices(planet.mesh);
  assert.ok(before.every((b, i) => b.distanceTo(after[i]) < 1e-6));
});

test('homeWorld sigue al hueso; dock lo devuelve a su casa EXACTA (posición, giro y tamaño)', () => {
  const { model, head } = fakeCreature();
  const scene = new THREE.Scene();
  scene.add(model);
  const [planet] = extractPlanets(THREE, model);
  const original = worldVertices(planet.mesh);
  releasePlanet(planet, scene);
  planet.mesh.position.set(5, 5, 5);
  planet.mesh.scale.multiplyScalar(3);
  head.rotation.y += 0.4; // la cabeza se ha movido mientras volaba
  model.updateMatrixWorld(true);
  const home = homeWorld(planet, new THREE.Vector3());
  dockPlanet(planet);
  assert.equal(planet.mesh.parent, planet.bone);
  assert.ok(planet.mesh.position.equals(planet.home.position));
  assert.ok(planet.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(home) < 1e-6);
  head.rotation.y -= 0.4;
  model.updateMatrixWorld(true);
  assert.ok(original.every((o, i) => o.distanceTo(worldVertices(planet.mesh)[i]) < 1e-6));
});
