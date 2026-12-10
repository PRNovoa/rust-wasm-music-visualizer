// Draws the Rust firefly swarm and its motes (pollen, wisps) as two InstancedMeshes. Positions,
// size, colour and the four that light the fog (always the same four) all come from
// rust/src/swarm.rs; this file copies them and hands Rust the perches and Titania's pose.
import { createSwarm, MOTE_MAX, SWARM_MAX } from './swarm.js';

const COLOR = '#d8ff9a';

export function createFireflies(THREE, { kernel, seed = 427, fallback }) {
  const swarm = createSwarm(kernel, { seed, fallback });
  const material = new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.025, 1), material, SWARM_MAX);
  mesh.name = 'Fireflies';
  // The motes share the additive material; their own colours carry the warmth.
  const motes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.012, 1), material, MOTE_MAX);
  motes.name = 'Motes';
  motes.visible = false; // drawn only while a mote lives
  for (const m of [mesh, motes]) {
    m.frustumCulled = false; // the swarm surrounds the camera
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(0, 0, 0)); // allocates instanceColor
  }

  // Stable objects the fog cards read every frame.
  const lights = Array.from({ length: 4 }, () => {
    const light = { position: new THREE.Vector3(), color: new THREE.Color(COLOR), level: 0 };
    light.intensity = () => light.level;
    return light;
  });

  function update({ values, stepped, reducedMotion }) {
    const out = swarm.step({ values, stepped, reducedMotion, count: mesh.count });
    mesh.instanceMatrix.array.set(out.matrices.subarray(0, mesh.count * 16));
    mesh.instanceColor.array.set(out.colors.subarray(0, mesh.count * 3));
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    lights.forEach((light, n) => {
      light.position.fromArray(out.lights, n * 4);
      light.level = out.lights[n * 4 + 3];
    });
    motes.visible = out.motesAlive > 0;
    if (motes.visible) {
      motes.instanceMatrix.array.set(out.motes);
      motes.instanceColor.array.set(out.moteColors);
      motes.instanceMatrix.needsUpdate = motes.instanceColor.needsUpdate = true;
    }
  }

  return {
    mesh, motes, lights, update,
    setCount(n) { mesh.count = Math.min(n, SWARM_MAX); },
    reseed: () => swarm.reseed(),
    clearTransients: () => swarm.clearTransients(),
    census: () => swarm.census(),
    setPerches: (rows) => swarm.perches(rows),
    setPose: (base, rotation, anchors) => swarm.pose(base, rotation, anchors),
    dispose: swarm.dispose,
  };
}
