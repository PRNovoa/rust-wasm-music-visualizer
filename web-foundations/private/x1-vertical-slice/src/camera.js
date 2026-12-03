// The composed shot and how far the viewer may orbit away from it. No audio-driven camera:
// the music moves the scene, never the lens.
export const SHOT = { position: [-2.6, 2.4, 7.2], target: [0, 1.9, 0] };
const NARROW = { aspect: 0.9, pullBack: 1.35 }; // portrait screens step back to fit Titania
const AZIMUTH_RANGE = 0.9; // radians either side of the composed view

export function createCameraRig(THREE, OrbitControls, camera, canvas) {
  const target = new THREE.Vector3(...SHOT.target);
  const offset = new THREE.Vector3(...SHOT.position).sub(target);
  const azimuth = Math.atan2(offset.x, offset.z);
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, {
    enablePan: false,
    enableDamping: false, // deliberate input stops immediately; no frame-based inertia
    minDistance: 5,
    maxDistance: 11,
    minPolarAngle: 0.9,
    // The plan said 1.45, but the composed shot sits at 1.506 rad (nearly level with her);
    // 1.52 keeps that shot reachable while still stopping the view going under the ground.
    maxPolarAngle: 1.52,
    minAzimuthAngle: azimuth - AZIMUTH_RANGE,
    maxAzimuthAngle: azimuth + AZIMUTH_RANGE,
  });

  function center() {
    const scale = camera.aspect < NARROW.aspect ? NARROW.pullBack : 1;
    camera.position.copy(target).addScaledVector(offset, scale);
    orbit.target.copy(target);
    orbit.update();
  }
  return { orbit, center, dispose: () => orbit.dispose() };
}
