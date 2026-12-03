// One InstancedMesh of glowing points. Positions depend only on the seed, media time and the
// values, so a replay of the same time and values gives the same swarm.
import { CAMERA_XZ, random } from './random.js';

export const FIREFLY_COUNT = { high: 300, low: 120 };
const COLOR = '#d8ff9a';

export function createFireflies(THREE, { seed = 427 } = {}) {
  const next = random(seed);
  const max = FIREFLY_COUNT.high;
  const homes = [];
  while (homes.length < max) {
    const angle = next() * Math.PI * 2, radius = 1.2 + next() * 9;
    const home = {
      x: Math.cos(angle) * radius, y: 0.3 + next() * 2.6, z: Math.sin(angle) * radius,
      phase: next() * Math.PI * 2, speed: 0.3 + next() * 0.7, blink: 0.6 + next() * 1.4,
    };
    // A firefly next to the lens fills the screen; 2 m clear also covers its drift.
    if (Math.hypot(home.x - CAMERA_XZ[0], home.z - CAMERA_XZ[1]) > 2) homes.push(home);
  }
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.025, 1),
    new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    max,
  );
  mesh.name = 'Fireflies';
  mesh.frustumCulled = false; // the swarm surrounds the camera
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const brightness = new Float32Array(max);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color();
  const still = new THREE.Quaternion();
  for (let i = 0; i < max; i++) mesh.setColorAt(i, color.set(0, 0, 0));

  // The brightest few light the fog; `lights` entries are stable objects the fog cards read.
  const lights = Array.from({ length: 4 }, () => {
    const light = { position: new THREE.Vector3(), color: new THREE.Color(COLOR), level: 0 };
    light.intensity = () => light.level;
    return light;
  });

  function update({ time, fireflies, tension, reducedMotion }) {
    const t = reducedMotion ? 0 : time; // reduced motion: the swarm holds still
    const reach = 0.25 + 0.6 * tension;
    for (let i = 0; i < mesh.count; i++) {
      const h = homes[i], s = t * h.speed;
      position.set(
        h.x + Math.sin(s + h.phase) * reach,
        h.y + Math.sin(s * 1.3 + h.phase * 2) * reach * 0.5,
        h.z + Math.cos(s * 0.8 + h.phase) * reach,
      );
      const b = fireflies * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * h.blink * 3 + h.phase)));
      brightness[i] = b;
      mesh.setMatrixAt(i, matrix.compose(position, still, scale.setScalar(0.5 + b)));
      mesh.setColorAt(i, color.setRGB(2 * b, 2 * b, 1.4 * b)); // above 1 so bloom catches it
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    // Pick the brightest four (selection over at most 300 values).
    const taken = new Set();
    for (const light of lights) {
      let best = -1;
      for (let i = 0; i < mesh.count; i++) if (!taken.has(i) && (best < 0 || brightness[i] > brightness[best])) best = i;
      light.level = best < 0 ? 0 : brightness[best];
      if (best >= 0) { taken.add(best); mesh.getMatrixAt(best, matrix); light.position.setFromMatrixPosition(matrix); }
    }
  }

  return { mesh, lights, update, setCount(n) { mesh.count = n; } };
}
