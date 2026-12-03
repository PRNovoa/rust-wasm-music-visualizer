// Seeded LCG in [0, 1): the same seed always builds the same forest of fireflies and fog.
// The composed camera's ground position (three.js x, z): layers keep clear of it.
export const CAMERA_XZ = [-2.6, 7.2];

export function random(seed) {
  let state = seed >>> 0;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
