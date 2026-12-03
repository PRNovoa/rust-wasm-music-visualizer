// Seeded LCG in [0, 1) for one-time layout (fog cards). rust/src/swarm.rs uses the same LCG.
// The composed camera's ground position (three.js x, z): layers keep clear of it.
export const CAMERA_XZ = [-2.6, 7.2];

export function random(seed) {
  let state = seed >>> 0;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
