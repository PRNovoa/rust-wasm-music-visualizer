// Draws the Rust firefly swarm as one InstancedMesh. Positions, size, colour and the four
// brightest (which light the fog) all come from rust/src/swarm.rs; this file only copies them.
import { createSwarm, SWARM_MAX } from './swarm.js';

export const FIREFLY_COUNT = { high: SWARM_MAX, low: 120 };
const COLOR = '#d8ff9a';

export function createFireflies(THREE, { kernel, seed = 427 }) {
  const swarm = createSwarm(kernel, { seed });
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.025, 1),
    new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    SWARM_MAX,
  );
  mesh.name = 'Fireflies';
  mesh.frustumCulled = false; // the swarm surrounds the camera
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0, 0, 0)); // allocates instanceColor

  // Stable objects the fog cards read every frame.
  const lights = Array.from({ length: 4 }, () => {
    const light = { position: new THREE.Vector3(), color: new THREE.Color(COLOR), level: 0 };
    light.intensity = () => light.level;
    return light;
  });

  function update({ time, fireflies, tension, reducedMotion }) {
    const out = swarm.step({ time, fireflies, tension, reducedMotion, count: mesh.count });
    mesh.instanceMatrix.array.set(out.matrices.subarray(0, mesh.count * 16));
    mesh.instanceColor.array.set(out.colors.subarray(0, mesh.count * 3));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    lights.forEach((light, n) => {
      light.position.fromArray(out.lights, n * 4);
      light.level = out.lights[n * 4 + 3];
    });
  }

  return { mesh, lights, update, setCount(n) { mesh.count = n; }, dispose: swarm.dispose };
}
