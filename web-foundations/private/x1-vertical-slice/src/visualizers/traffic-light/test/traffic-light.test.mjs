import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer } from '../src/visualizers/traffic-light.js';

const names = ['Red lamp', 'Amber lamp', 'Green lamp'];
const values = (lamps, levels = [1, 1, 1]) => ({ lamps, levels });

test('every lamp in the bitmask lights, others stay dim; 0 leaves all dim', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const lamps = names.map((name) => scene.getObjectByName(name));
  assert.ok(lamps.every(Boolean));
  for (let mask = 1; mask <= 7; mask++) {
    visualizer.update({ values: values(mask), time: 0, motionTime: 0, reducedMotion: false });
    lamps.forEach((mesh, i) => {
      if (mask & (1 << i)) assert.ok(mesh.material.emissiveIntensity > 1, `${mesh.name} should be lit for mask ${mask}`);
      else assert.ok(mesh.material.emissiveIntensity < 0.1, `${mesh.name} should be dim for mask ${mask}`);
    });
  }
  visualizer.update({ values: values(0), time: 0, motionTime: 0, reducedMotion: false });
  assert.ok(lamps.every((mesh) => mesh.material.emissiveIntensity < 0.1));
  visualizer.dispose();
});

test('reduced motion freezes transforms but colour still follows the lamp', () => {
  const scene = new THREE.Scene();
  const features = { rms: 1, bass: 1, mid: 1, high: 1 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const transforms = () => {
    root.updateMatrixWorld(true);
    const result = [];
    root.traverse((object) => result.push([...object.matrixWorld.elements]));
    return result;
  };
  // A beat at 120 BPM starts the pigeon's half-time bob (one second long).
  Object.assign(features, { bpm: 120, beatPulse: 1 });
  visualizer.update({ values: values(1), time: 1, motionTime: 1, reducedMotion: false });
  features.beatPulse = 0;
  const moving = transforms();
  visualizer.update({ values: values(1), time: 1.25, motionTime: 1.25, reducedMotion: false });
  assert.notDeepEqual(transforms(), moving);
  visualizer.update({ values: values(1), time: 1.3, motionTime: 1.3, reducedMotion: true });
  const still = transforms();
  visualizer.update({ values: values(4), time: 1.5, motionTime: 1.5, reducedMotion: true });
  assert.deepEqual(transforms(), still);
  assert.ok(scene.getObjectByName('Green lamp').material.emissiveIntensity > 1);
  visualizer.dispose();
});

test('lit lamps grow brighter and dimmer with their tone strength, but stay above off', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const glow = (name) => scene.getObjectByName(name).material.emissiveIntensity;
  visualizer.update({ values: values(7, [1, 0.3, 0]), time: 0, motionTime: 0, reducedMotion: true });
  const [red, amber, green] = names.map(glow);
  assert.ok(red > amber && amber > green, `brightness should follow level: ${red} > ${amber} > ${green}`);
  assert.ok(green > 0.1, `a lit lamp with a weak tone (${green}) must still read as on`);
  // The same lamp dims as its tone fades.
  visualizer.update({ values: values(1, [0.2, 0, 0]), time: 0, motionTime: 0, reducedMotion: true });
  assert.ok(glow('Red lamp') < red / 2, 'red should dim when its tone fades');
  visualizer.dispose();
});

test('pedestrian crossing shows wait by default and cross when walk is set, even in reduced motion', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0, bass: 0, mid: 0, high: 0 }, options: {} });
  const wait = scene.getObjectByName('Wait signal').material;
  const walk = scene.getObjectByName('Walk signal').material;
  visualizer.update({ values: values(0), time: 0, motionTime: 0, reducedMotion: false });
  assert.ok(wait.emissiveIntensity > 1 && walk.emissiveIntensity < 0.1, 'wait lit before any beat');
  visualizer.update({ values: { ...values(0), walk: true }, time: 0, motionTime: 0, reducedMotion: true });
  assert.ok(walk.emissiveIntensity > 1 && wait.emissiveIntensity < 0.1, 'cross lit after a beat');
  visualizer.dispose();
});

test('street lights flare on a beat, fade, and ignore beats closer than 0.34 s', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5, beatPulse: 0 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const lens = scene.getObjectByName('Street light lenses').material;
  const frame = (time, beatPulse) => {
    features.beatPulse = beatPulse;
    visualizer.update({ values: values(0), time, motionTime: time, delta: 1 / 60, reducedMotion: true });
    return lens.emissiveIntensity;
  };
  const resting = frame(0, 0);
  const flare = frame(1, 1);
  assert.ok(flare > resting * 1.5, `beat should flare the lamps: ${resting} -> ${flare}`);
  let level = flare;
  for (let i = 1; i <= 60; i++) level = frame(1 + i / 60, 0);
  assert.ok(level < resting * 1.05, `flare should fade back to rest within a second, still ${level}`);
  const again = frame(2.6, 1); // a new beat later flares again...
  assert.equal(again, flare);
  const tooSoon = frame(2.7, 1); // ...but one 0.1 s after it is ignored, so the lamps keep fading
  assert.ok(tooSoon < again, `beats under 0.34 s apart must not re-flare: ${again} -> ${tooSoon}`);
  visualizer.dispose();
});

test('pigeon bobs once every two beats, traffic lights stay still, reduced motion freezes the bob', () => {
  const scene = new THREE.Scene();
  const features = { rms: 1, bass: 1, mid: 1, high: 1, bpm: 120, beatPulse: 0 }; // 0.5 s beats
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const light = scene.getObjectByName('Traffic light A');
  const head = scene.getObjectByName('Pigeon head');
  const at = (time, beatPulse = 0, reducedMotion = false) => {
    features.beatPulse = beatPulse;
    visualizer.update({ values: values(1), time, motionTime: time, delta: 1 / 60, reducedMotion });
    return head.position.x;
  };
  const lightPose = () => {
    scene.updateMatrixWorld(true);
    const poses = [];
    light.traverse((object) => { if (object !== head && object.parent !== head) poses.push([...object.matrixWorld.elements]); });
    return poses;
  };
  assert.equal(at(0.5), 0, 'no beats yet: the pigeon rests');
  const lightBefore = lightPose();
  at(1, 1); // a beat starts a one-second (two-beat) bob
  assert.ok(at(1.25) > 0.03, 'head forward a quarter of the way through');
  assert.deepEqual(lightPose(), lightBefore, 'heavy bass must not move the traffic light');
  at(1.5, 1); // the next beat is ignored: the bob is only half done
  assert.ok(at(1.75) < -0.03, 'still the same bob, now on its way back');
  assert.equal(at(2.1), 0, 'the bob is over');
  at(2.2, 1); // the beat after that starts a new bob
  assert.ok(at(2.45) > 0.03, 'new bob on every second beat');
  assert.equal(at(2.5, 0, true), 0, 'reduced motion freezes the bob');
  visualizer.dispose();
});

test('tree canopies swell with the bass level (the red lamp band) and hold still under reduced motion', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const canopies = scene.getObjectByName('Tree canopies');
  const size = () => { const m = new THREE.Matrix4(); canopies.getMatrixAt(0, m); return new THREE.Vector3().setFromMatrixScale(m).x; };
  const frame = (levels, reducedMotion = false) => { visualizer.update({ values: values(7, levels), time: 0, motionTime: 0, reducedMotion }); return size(); };
  const rest = frame([0, 1, 1]); // loud mids and highs alone do not move the leaves
  const swollen = frame([1, 0, 0]);
  assert.ok(swollen > rest * 1.1, `canopy should grow with bass: ${rest} -> ${swollen}`);
  assert.ok(frame([0.3, 0, 0]) < swollen, 'and shrink back as the bass fades');
  assert.equal(frame([1, 0, 0], true), rest, 'reduced motion holds the canopy at rest size');
  visualizer.dispose();
});

test('street lights bend (not tilt) with the green lamp and straighten when it is off or in reduced motion', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const posts = scene.getObjectByName('Street light posts');
  const bend = posts.material.userData.bend; // tip angle the vertex shader curves the posts by
  const upright = () => {
    const m = new THREE.Matrix4();
    posts.getMatrixAt(0, m);
    return new THREE.Vector3(0, 1, 0).transformDirection(m).angleTo(new THREE.Vector3(0, 1, 0)) < 1e-9;
  };
  const frame = (lamps, levels, reducedMotion = false) => { visualizer.update({ values: values(lamps, levels), time: 0, motionTime: 0, reducedMotion }); return bend.value; };
  assert.equal(frame(3, [1, 1, 1]), 0, 'green off: straight, however loud the other bands');
  const full = frame(4, [0, 0, 1]);
  assert.ok(Math.abs(full - 0.15) < 1e-9, `green at its peak bends the tip ~0.15 rad, got ${full}`);
  assert.ok(upright(), 'the base stays planted: the instance itself never tilts');
  assert.ok(frame(4, [0, 0, 0.4]) < full / 2, 'a dimmer green bends less');
  assert.equal(frame(4, [0, 0, 1], true), 0, 'reduced motion keeps them straight');
  const trafficPost = scene.getObjectByName('Traffic light A').children.find((child) => child.isMesh); // its post
  assert.ok(trafficPost.material, 'traffic light A has a post');
  assert.equal(trafficPost.material.userData.bend, undefined, 'traffic light posts never bend');
  visualizer.dispose();
});

test('windows grow with the amber lamp, shrink back when it is off, and hold under reduced motion', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const glass = scene.getObjectByName('Window glass');
  const doors = scene.getObjectByName('Doors');
  const width = (mesh) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(0, m); return new THREE.Vector3().setFromMatrixScale(m).x; };
  const frame = (lamps, levels, reducedMotion = false) => { visualizer.update({ values: values(lamps, levels), time: 0, motionTime: 0, reducedMotion }); return width(glass); };
  const rest = frame(5, [1, 1, 1]); // amber off: normal size, however loud the other bands
  const door = width(doors);
  const full = frame(2, [0, 1, 0]);
  assert.ok(Math.abs(full / rest - 1.2) < 1e-6, `amber at its peak grows windows 20%: ${rest} -> ${full}`);
  assert.equal(width(doors), door, 'doors stay the same size');
  assert.ok(frame(2, [0, 0.4, 0]) < rest * 1.1, 'a dimmer amber grows them less');
  assert.equal(frame(2, [0, 1, 0], true), rest, 'reduced motion holds them at normal size');
  visualizer.dispose();
});

test('window boxes hang from their frames and drop as the windows grow, never overlapping them', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }, options: {} });
  const frames = scene.getObjectByName('Window frames');
  const boxes = scene.getObjectByName('Window boxes');
  assert.ok(boxes.count > 30 && boxes.count < frames.count / 3, `some windows have plants: ${boxes.count} of ${frames.count}`);
  // Distance down the street from the intersection (centre ≈ (-9.8, 6.1)): far buildings have none.
  const down = (mesh) => Array.from({ length: mesh.count }, (_, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); const p = new THREE.Vector3().setFromMatrixPosition(m); return Math.max(Math.abs(p.x + 9.8), Math.abs(p.z - 6.1)); });
  assert.ok(Math.max(...down(frames)) > 80, 'windows run to the horizon');
  assert.ok(Math.max(...down(boxes)) < 60, `but the furthest buildings have no plants: ${Math.max(...down(boxes))}`);
  const flowers = scene.getObjectByName('Window flowers');
  assert.ok(flowers.count > boxes.count / 4 && flowers.count < boxes.count * 0.75, `some boxes have red flowers: ${flowers.count} of ${boxes.count}`);
  const pose = (mesh, i) => {
    const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    return { p, s };
  };
  const check = (label) => {
    for (let b = 0; b < boxes.count; b++) {
      const box = pose(boxes, b);
      let frame = null;
      for (let f = 0; f < frames.count; f++) { // the nearest window above it in the same column
        const candidate = pose(frames, f);
        if (Math.hypot(candidate.p.x - box.p.x, candidate.p.z - box.p.z) < 1e-6 && candidate.p.y > box.p.y && (!frame || candidate.p.y < frame.p.y)) frame = candidate;
      }
      assert.ok(frame, `${label}: box ${b} sits under a window`);
      const frameBottom = frame.p.y - 1.2 * frame.s.y; // frame plane is 2.4 tall
      assert.ok(Math.abs(frameBottom - box.p.y) < 1e-4, `${label}: box ${b} top is flush with its frame bottom`);
      assert.ok(1.4 * box.s.x < 1.75 * frame.s.x, `${label}: box ${b} is narrower than its frame`);
    }
  };
  visualizer.update({ values: values(0, [0, 0, 0]), time: 0, motionTime: 0, reducedMotion: false });
  check('rest');
  visualizer.update({ values: values(2, [0, 1, 0]), time: 0, motionTime: 0, reducedMotion: false });
  check('amber peak');
  // Hidden from behind their wall (inside the building): each plant shader gets the wall-side check;
  // the trees' leaves keep the plain shader.
  for (const name of ['Window boxes', 'Window plants', 'Window flowers']) {
    const shader = { vertexShader: 'void main() {\n#include <begin_vertex>\n}', uniforms: {} };
    scene.getObjectByName(name).material.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('dot(cameraPosition - plantWorld[3].xyz, plantWorld[2].xyz) < 0.0'), `${name} hide from inside`);
  }
  assert.equal(scene.getObjectByName('Tree canopies').material.onBeforeCompile.toString().includes('plantWorld'), false, 'trees are unaffected');
  visualizer.dispose();
});

test('sticker decal sits low on the back of light E, opposite the main light, hidden until its image loads', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0, bass: 0, mid: 0, high: 0 }, options: {} });
  const decal = scene.getObjectByName('Sticker decal');
  assert.equal(decal.visible, false, 'no URL (Node): nothing to show, and no request made');
  let light = decal.parent;
  while (light && !light.name.startsWith('Traffic light ')) light = light.parent;
  assert.equal(light?.name, 'Traffic light E');
  const housing = decal.parent.children.find((child) => child.geometry?.type === 'BoxGeometry');
  const box = housing.geometry.parameters;
  assert.ok(decal.position.z < -box.depth / 2 && decal.position.z > -box.depth / 2 - 0.02, 'just behind the back face');
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(decal.quaternion);
  assert.ok(facing.z < -0.999, 'faces away from the lamps');
  // The stickers SVG is 1434 × 1744; even a square image fits the back.
  assert.ok(decal.geometry.parameters.width <= box.width && decal.geometry.parameters.height <= box.height);
  const { height } = decal.geometry.parameters;
  assert.ok(decal.position.y - height / 2 > -box.height / 2 && decal.position.y < 0, 'low on the box, not past its bottom');
  visualizer.dispose();
});

test('dispose twice frees each shared resource once and empties the scene', () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: { rms: 0, bass: 0, mid: 0, high: 0 }, options: {} });
  const root = scene.children[0];
  visualizer.resize({ width: 390, height: 500, pixelRatio: 1.5 }); // part of the host contract: must not throw
  const resources = new Set();
  root.traverse((object) => { if (object.geometry) resources.add(object.geometry); if (object.material) resources.add(object.material); });
  const counts = new Map([...resources].map((resource) => [resource, 0]));
  for (const resource of resources) resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  visualizer.dispose();
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok([...counts.values()].every((count) => count === 1));
});
