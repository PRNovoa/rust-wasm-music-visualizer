import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer } from '../src/visualizers/pulso-cancha.js';

test('visualizer builds articulated player & court hierarchy, animates crossover, honors reduced motion and disposes once', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0.7, lowEnergy: 0.85, highEnergy: 0.9 };
  const visualizer = createVisualizer({ scene, THREE, features, options: { loadGlb: false } });
  const root = scene.getObjectByName('El Pulso de la Cancha');
  assert.ok(root);

  for (const name of [
    'Court_Floor',
    'Court_Lines',
    'Arena_Bleachers',
    'Crowd_Root',
    'Crowd_Row_0',
    'Crowd_Arms_0',
    'Hoop_Structure',
    'Hoop_RimNet',
    'Basketball_Ball',
    'Basketball_Seams',
    'Player_Root',
    'Player_Shoes',
    'Player_Shins',
    'Player_Thighs',
    'Player_Torso',
    'Player_Head',
    'Player_UpperArm_R',
    'Player_Forearm_R',
    'Player_UpperArm_L',
    'Player_Forearm_L',
  ]) {
    assert.ok(root.getObjectByName(name), `Missing expected scene node ${name}`);
  }

  const transforms = () => {
    root.updateMatrixWorld(true);
    const list = [];
    root.traverse((obj) => list.push([...obj.matrixWorld.elements]));
    return list;
  };

  const rightHandValues = {
    ballHeight: 0.75,
    floorImpact: 0.2,
    playerCrouch: 0.65,
    armDrive: 0.6,
    crossover: 0.0,
    crowdCheer: 0.88,
    rimGlow: 0.85,
    courtGlow: 0.72,
    onsetPulse: 0.9,
  };

  visualizer.update({ values: { ...rightHandValues, ballHeight: 1.0 }, time: 4, motionTime: 4, reducedMotion: false });
  const frameRight = transforms();
  const ball = root.getObjectByName('Basketball_Ball');
  const forearmR = root.getObjectByName('Player_Forearm_R');
  const palmWorld = forearmR.localToWorld(new THREE.Vector3(0, -0.28, 0));
  const ballTopWorld = new THREE.Vector3(ball.position.x, ball.position.y + 0.122, ball.position.z);
  assert.ok(ball.position.x < -0.2, 'crossover=0 should place ball in right hand (-X)');
  assert.ok(palmWorld.distanceTo(ballTopWorld) < 0.03, 'at ballHeight=1, palm must touch top of ball');

  const leftHandBounce = {
    ...rightHandValues,
    ballHeight: 0.0,
    floorImpact: 0.95,
    crossover: 1.0,
  };
  visualizer.update({ values: leftHandBounce, time: 6, motionTime: 6, reducedMotion: false });
  assert.notDeepEqual(transforms(), frameRight);
  assert.ok(ball.position.x > 0.2, 'crossover=1 should place ball in left hand (+X)');
  const ballBottomY = ball.position.y - 0.122 * ball.scale.y;
  assert.ok(Math.abs(ballBottomY) < 0.005, `at ballHeight=0, ball bottom must touch floor y=0 (got ${ballBottomY})`);
  const crowdRow0 = root.getObjectByName('Crowd_Row_0');
  const crowdArms0 = root.getObjectByName('Crowd_Arms_0');
  assert.ok(crowdRow0.position.y > 0.05, 'bleacher spectators must jump on floorImpact/music');
  assert.ok(crowdArms0.rotation.x < 0, 'bleacher spectators must raise cheering arms on active music');

  // Reduced motion freezes all spatial transforms while still updating luminance/emissive intensity
  visualizer.update({ values: rightHandValues, time: 4, motionTime: 4, reducedMotion: true });
  const stillTransforms = transforms();
  const seamsParent = root.getObjectByName('Basketball_Seams');
  const seamMesh = seamsParent.isMesh ? seamsParent : seamsParent.children[0];
  const brightEmissive = seamMesh.material.emissiveIntensity;

  visualizer.update(
    {
      values: { ...rightHandValues, floorImpact: 0.0, rimGlow: 0.0, courtGlow: 0.0 },
      time: 40,
      motionTime: 40,
      reducedMotion: true,
    }
  );
  assert.deepEqual(transforms(), stillTransforms, 'reducedMotion must freeze geometry transforms');
  assert.ok(seamMesh.material.emissiveIntensity < brightEmissive, 'luminance should still transition');

  visualizer.resize({ width: 390, height: 844, pixelRatio: 1.5 });
  assert.deepEqual(root.userData.viewport, { width: 390, height: 844, pixelRatio: 1.5 });

  const resources = new Set();
  root.traverse((obj) => {
    if (obj.geometry) resources.add(obj.geometry);
    if (obj.material) resources.add(obj.material);
  });
  const counts = new Map([...resources].map((r) => [r, 0]));
  for (const r of resources) {
    r.addEventListener('dispose', () => counts.set(r, counts.get(r) + 1));
  }

  visualizer.dispose();
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok([...counts.values()].every((count) => count === 1));
});

test('visualizer activates procedural fallback and reports readable warning on GLB failure', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0, lowEnergy: 0, highEnergy: 0 };
  let reportedStatus = null;

  const visualizer = createVisualizer({
    scene,
    THREE,
    features,
    options: {
      forceFallback: true,
      onModelStatus: (info) => {
        reportedStatus = info;
      },
    },
  });

  assert.ok(reportedStatus);
  assert.equal(reportedStatus.fallback, true);
  assert.equal(reportedStatus.source, 'fallback');
  assert.ok(reportedStatus.message.length > 10);
  assert.ok(scene.getObjectByName('Basketball_Ball'));
  assert.ok(scene.getObjectByName('Player_Torso'));
  visualizer.dispose();
});
