import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer, TRAFFIC, trafficRate } from '../src/visualizers/campo-de-trigo.js';

const quiet = { lean: 0, ripple: 0, glow: 0.25 };
const loud = { lean: 0.6, ripple: 0.15, glow: 1.4 };

function build(features = { rms: 0, bass: 0, high: 0 }) {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const wind = () => Object.fromEntries(Object.entries(root.userData.wind).map(([k, u]) => [k, u.value]));
  return { scene, visualizer, root, wind };
}

test('the field, the road, the town sign and a far Villalpando are all in the scene', () => {
  const { root, visualizer } = build();
  for (const name of ['Campo de trigo', 'Carretera', 'Cartel de Villalpando', 'Pueblo de Villalpando', 'Villamayor de Campos', 'Pueblo lejano', 'Trigo del horizonte', 'Tierra de Campos', 'Camino de tierra', 'Tendido eléctrico', 'Hitos de la carretera', 'Villalpando', 'Villalpando tachado', 'Trigo lejano', 'Cielo', 'Tierra']) {
    assert.ok(root.getObjectByName(name), `missing ${name}`);
  }
  const field = root.getObjectByName('Campo de trigo');
  assert.equal(field.count, 8500);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  for (let i = 0; i < field.count; i++) {
    field.getMatrixAt(i, matrix);
    position.setFromMatrixPosition(matrix);
    assert.ok(Math.abs(position.x - (-4.3)) >= 4, 'no wheat grows on the road or its shoulders');
  }
  visualizer.dispose();
});

test('the wind follows the Rust values, repeats them exactly and is still in silence', () => {
  const { visualizer, wind } = build();
  visualizer.update({ values: quiet, time: 0, motionTime: 0, delta: 1 / 60, reducedMotion: false });
  assert.equal(wind().uLean, 0);
  assert.equal(wind().uRipple, 0);
  visualizer.update({ values: loud, time: 12, motionTime: 12, delta: 1 / 60, reducedMotion: false });
  const first = wind();
  assert.ok(first.uLean > 0.5 && first.uRipple > 0.1);
  visualizer.update({ values: quiet, time: 40, motionTime: 40, delta: 1 / 60, reducedMotion: false });
  visualizer.update({ values: loud, time: 12, motionTime: 12, delta: 1 / 60, reducedMotion: false });
  assert.deepEqual(wind(), first, 'same values and time give the same field');
  visualizer.dispose();
});

test('reduced motion keeps the wheat still while the light keeps following the music', () => {
  const { visualizer, wind, root } = build();
  const ears = root.getObjectByName('Campo de trigo').material[1];
  visualizer.update({ values: loud, time: 5, motionTime: 5, delta: 1 / 60, reducedMotion: true });
  assert.deepEqual([wind().uLean, wind().uRipple, wind().uIdle], [0, 0, 0]);
  const bright = ears.emissiveIntensity;
  visualizer.update({ values: quiet, time: 6, motionTime: 6, delta: 1 / 60, reducedMotion: true });
  assert.ok(ears.emissiveIntensity < bright, 'the highs still change the light');
  visualizer.dispose();
});

test('the two town signs stay still and tell the camera where to look', () => {
  const { visualizer, root } = build();
  const sign = root.getObjectByName('Cartel de Villalpando');
  const exit = root.getObjectByName('Cartel de salida de Villalpando');
  for (let i = 0; i < 120; i++) visualizer.update({ values: loud, time: i / 60, motionTime: i / 60, delta: 1 / 60, reducedMotion: false });
  assert.equal(sign.rotation.y, 0, 'the entry sign never turns: the camera flies to the other one');
  assert.equal(exit.rotation.y, Math.PI, 'the end-of-town sign faces the other way');
  const near = (a, b) => Math.abs(a.x - b.position.x) < 1e-6 && Math.abs(a.z - b.position.z) < 1e-6;
  assert.ok(near(visualizer.signFocus, sign) && near(visualizer.exitFocus, exit));
  assert.equal(visualizer.pickables.length, 4, 'both signs can be clicked');
  visualizer.dispose();
});

test('the land reaches the horizon: far wheat, a long road and a whole town', () => {
  const { root, visualizer } = build();
  const far = root.getObjectByName('Trigo lejano');
  assert.ok(far.count >= 10000);
  const ground = root.getObjectByName('Tierra');
  ground.geometry.computeBoundingSphere();
  assert.ok(ground.geometry.boundingSphere.radius > 100, 'the ground goes beyond what the camera can see');
  const town = root.getObjectByName('Pueblo de Villalpando');
  assert.ok(town.children.length >= 3 && town.children.length <= 5, 'the town is merged into a few meshes (houses, church, windows, storks)');
  assert.ok(town.getObjectByName('Pueblo · casas').geometry.attributes.color, 'colour and haze are baked into the vertices');
  visualizer.dispose();
});

test('dispose releases every geometry and material once and can be called twice', () => {
  const { scene, visualizer, root } = build();
  const resources = new Set();
  root.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((m) => resources.add(m));
  });
  const counts = new Map([...resources].map((resource) => [resource, 0]));
  for (const resource of resources) resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  visualizer.dispose();
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok([...counts.values()].every((count) => count === 1));
});

test('the mids rattle the sign plate a few degrees on its clamps, and silence or reduced motion stop it', () => {
  const { visualizer, root } = build();
  const sign = root.getObjectByName('Cartel de Villalpando');
  const plate = root.getObjectByName('Placa del cartel');
  const posts = sign.children.filter((c) => c !== plate).map((c) => c.position.clone());
  let biggest = 0;
  for (let i = 0; i < 240; i++) {
    visualizer.update({ values: { ...loud, assemblyTwist: 0.55 }, time: i / 60, motionTime: i / 60, delta: 1 / 60, reducedMotion: false });
    biggest = Math.max(biggest, Math.abs(plate.rotation.x));
  }
  assert.ok(biggest > 0.01, 'loud mids shake the plate');
  assert.ok(biggest <= 0.055 + 1e-9, 'never more than about 3 degrees');
  assert.deepEqual(sign.children.filter((c) => c !== plate).map((c) => c.position), posts, 'the posts stay where they are');
  for (let i = 0; i < 240; i++) visualizer.update({ values: { ...quiet, assemblyTwist: 0 }, time: 4 + i / 60, motionTime: 4 + i / 60, delta: 1 / 60, reducedMotion: false });
  assert.ok(Math.abs(plate.rotation.x) < 1e-3, 'in silence the plate settles');
  for (let i = 0; i < 240; i++) visualizer.update({ values: { ...loud, assemblyTwist: 0.55 }, time: 8 + i / 60, motionTime: 8 + i / 60, delta: 1 / 60, reducedMotion: true });
  assert.ok(Math.abs(plate.rotation.x) < 1e-3, 'reduced motion keeps the sign still');
  visualizer.dispose();
});

test('the town sign and the traffic signs stand on the right-hand side for drivers going to Villalpando', () => {
  const { root, visualizer } = build();
  // Traffic to Villalpando drives towards -z: its right-hand side is +x of the road.
  const road = -4.3;
  const town = root.getObjectByName('Cartel de Villalpando').position;
  assert.ok(town.x > road + 3.9);
  const order = ['Señal P-24 ciervos', 'Señal R-301 50', 'Señal R-305 prohibido adelantar', 'Señal P-1b intersección'];
  const signs = order.map((name) => root.getObjectByName(name));
  signs.forEach((sign, i) => {
    assert.ok(sign, `missing ${order[i]}`);
    assert.ok(sign.position.x > road + 3.9, `${order[i]} is on the right shoulder`);
  });
  // Driving to Villalpando: the deer in the open fields, the town sign, then the 50,
  // no overtaking and the junction with the dirt track.
  const z = signs.map((sign) => sign.position.z);
  assert.ok(z[0] > town.z && town.z > z[1] && z[1] > z[2] && z[2] > z[3]);
  // The town sign on both shoulders: entry on the right, end-of-town (crossed out) on the left facing the other way.
  const exit = root.getObjectByName('Cartel de salida de Villalpando');
  assert.ok(exit && exit.position.x < road - 3.9 && Math.abs(exit.position.z - town.z) < 1e-6);
  assert.ok(Math.cos(exit.rotation.y) < 0, 'it faces the drivers leaving Villalpando');
  assert.ok(root.getObjectByName('Villalpando tachado'));
  assert.equal(root.getObjectByName('Cartel de Villalpando').getObjectByName('Villalpando tachado'), undefined, 'the entry sign has a bare back');
  // Signs on both sides: turned-round signs for the other direction on the left.
  assert.equal(root.getObjectByName('Señal R-301 50 (izquierda)'), undefined, 'only one 50, on the right');
  const back = root.getObjectByName('Señal P-1c intersección (izquierda)');
  assert.ok(back.position.x < road - 3.9 && Math.cos(back.rotation.y) < 0, 'faces the drivers coming out of Villalpando');
  visualizer.dispose();
});

test('the road looks like the real one: concrete poles on the right, grass and poppies on the verge, the entrance landmarks', () => {
  const { root, visualizer } = build();
  for (const name of ['Hierba del arcén', 'Amapolas', 'Campo · concrete', 'Campo · panels', 'Campo · cypress', 'Campo · shedRoofs']) {
    assert.ok(root.getObjectByName(name), `missing ${name}`);
  }
  assert.ok(root.getObjectByName('Hierba del arcén').count > 800);
  const wires = root.getObjectByName('Tendido eléctrico').geometry.attributes.position;
  assert.ok(wires.getX(0) > -4.3 + 3, 'the power line runs on the right of the road');
  visualizer.dispose();
});

test('signs, towers and dovecotes have a card, and a click finds their invisible box', () => {
  const { scene, visualizer } = build();
  // The renderer updates world matrices every frame; here there is no renderer.
  scene.updateMatrixWorld(true);
  const targets = visualizer.infoTargets;
  assert.ok(targets.length >= 15, 'every traffic sign plus the landmarks');
  for (const box of targets) {
    assert.equal(box.visible, false, 'the click boxes are never drawn');
    const { title, text, focus, distance } = box.userData.info;
    assert.ok(title && text.length > 40 && focus.isVector3 && distance > 0);
  }
  const tower = targets.find((t) => t.userData.info.title === 'Water tower');
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
  camera.position.set(tower.position.x, tower.position.y, tower.position.z + 30);
  camera.lookAt(tower.position);
  camera.updateMatrixWorld();
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const [hit] = raycaster.intersectObjects(targets, false);
  // Compare titles, not meshes: a failing assert on a Mesh prints the whole scene.
  assert.equal(hit?.object.userData.info.title, 'Water tower', 'the raycaster hits a box that is not drawn');
  visualizer.dispose();
});

test('traffic flows in both lanes, a strong beat adds a car, and reduced motion clears the road', () => {
  const { visualizer, root } = build();
  const cars = [];
  root.traverse((o) => { if (o.name === 'Coche') cars.push(o); });
  assert.equal(cars.length, TRAFFIC.pool, 'a small pool of vehicles');
  const step = (beat, reducedMotion = false, delta = 1 / 60) => visualizer.update({ values: { ...quiet, beat }, time: 0, delta, reducedMotion });
  const moving = () => cars.filter((c) => c.visible);
  step(0); step(0); // the first frames only warm every vehicle up, invisibly
  assert.equal(moving().length, 0, 'nothing on the road after the warm-up');
  step(1, true);
  assert.equal(moving().length, 0, 'reduced motion: an empty road');
  step(1);
  assert.equal(moving().length, 1, 'a strong beat brings a car');
  // Even in silence a trickle of cars keeps coming, in both lanes, each on its own side.
  const lanes = new Set();
  for (let i = 0; i < 60 * 60; i++) {
    step(0);
    for (const c of moving()) {
      const towardsTown = Math.abs(c.rotation.y) < 0.1;
      assert.equal(c.position.x > -4.3, towardsTown, 'Spain drives on the right');
      lanes.add(towardsTown);
    }
  }
  assert.deepEqual([...lanes].sort(), [false, true], 'both directions');
  assert.ok(visualizer.traffic >= 0 && visualizer.traffic <= TRAFFIC.pool);
  // Broken deltas never throw a car off the road.
  step(1, false, NaN); step(1, false, Infinity); step(1, false, -1);
  for (const c of moving()) assert.ok(Number.isFinite(c.position.z));
  step(0, true);
  assert.equal(moving().length, 0, 'reduced motion clears the road');
  // Nobody pops in or out: a vehicle is see-through at the ends of the road and solid in the middle.
  for (let i = 0; i < 60 * 12 && !moving().length; i++) step(0);
  const [arriving] = moving();
  const paint = arriving.userData.materials[0];
  assert.ok(paint.opacity < 0.2, 'it arrives faded');
  for (let i = 0; i < 60 * 3; i++) step(0);
  assert.ok(!arriving.visible || paint.opacity > 0.9, 'solid once it is on the road');
});
test('the road is busy at rush hours and almost empty at night', () => {
  for (const rush of [8, 14.5, 19]) assert.ok(trafficRate(rush) >= 1.9, `rush hour at ${rush}`);
  assert.ok(trafficRate(11) > 0.8 && trafficRate(11) < 1.2, 'an ordinary morning');
  for (const night of [1, 3, 23.7]) assert.ok(trafficRate(night) < 0.2, `quiet at ${night}`);
  for (const bad of [NaN, Infinity, -5, 30]) assert.ok(Number.isFinite(trafficRate(bad)) && trafficRate(bad) > 0);
  // Count the cars over ten minutes at 08:00 and at 03:00.
  const count = (hour) => {
    const { visualizer, root } = build();
    const cars = [];
    root.traverse((o) => { if (o.name === 'Coche') cars.push(o); });
    let arrivals = 0, before = 0;
    for (let i = 0; i < 60 * 600; i += 6) {
      visualizer.update({ values: { ...quiet, beat: 0 }, time: i / 60, delta: 0.1, reducedMotion: false, hour });
      const now = cars.filter((c) => c.visible).length;
      if (now > before) arrivals += now - before;
      before = now;
    }
    visualizer.dispose();
    return arrivals;
  };
  const morning = count(8), night = count(3);
  assert.ok(morning > night * 4, `morning ${morning} cars, night ${night}`);
});

test('vehicles queue behind the tractor and never drive into each other', () => {
  const { visualizer, root } = build();
  const cars = [];
  root.traverse((o) => { if (o.name === 'Coche') cars.push(o); });
  let closest = Infinity, fastest = 0;
  const last = new Map();
  for (let i = 0; i < 60 * 300; i++) {
    // Rush hour and a beat every two thirds of a second: the busiest the road gets.
    visualizer.update({ values: { ...quiet, beat: i % 40 === 0 ? 1 : 0 }, time: i / 60, delta: 1 / 60, reducedMotion: false, hour: 8 });
    if (i < 5) continue;
    const moving = cars.filter((c) => c.visible);
    for (const a of moving) {
      if (last.has(a)) fastest = Math.max(fastest, Math.abs(a.position.z - last.get(a)) * 60);
      last.set(a, a.position.z);
      for (const b of moving) if (a !== b && Math.abs(a.rotation.y - b.rotation.y) < 0.1) closest = Math.min(closest, Math.abs(a.position.z - b.position.z));
    }
    for (const c of cars) if (!c.visible) last.delete(c);
  }
  assert.ok(closest >= 6.9, `two vehicles in one lane came within ${closest.toFixed(2)} m`);
  assert.ok(fastest < 25, `a vehicle jumped at ${fastest.toFixed(1)} m/s`);
  visualizer.dispose();
});
