// Camera placement around traffic light A: pure math, so it can be unit-tested.
export const VIEW_TARGET = [-3.8, 3.78, -0.4]; // traffic light A (curbLeft + 1, curbFront - 1), at the amber lamp
export const CAMERA_FLOOR = -1.17; // lowest camera y: 0.4 above the sidewalk (groundY −1.57)

// The camera's offset from VIEW_TARGET for a turn `angle`, a height angle `elevation` (both
// radians) and a straight-line `distance`. Two limits bring it in along its line of sight,
// keeping the height angle: never inside building A, the light's own corner (it starts 4.0 east
// and 4.6 north of the light; 0.6 margin), and never below the street when looking up from under
// the light. The other buildings are out of reach.
export function cameraOffset(angle, elevation, distance) {
  let across = distance * Math.cos(elevation);
  const east = Math.sin(angle), north = -Math.cos(angle);
  if (east > 0 && north > 0) across = Math.min(across, Math.max(3.4 / east, 4.0 / north));
  if (elevation < 0) across = Math.min(across, (CAMERA_FLOOR - VIEW_TARGET[1]) / Math.tan(elevation));
  return [Math.sin(angle) * across, across * Math.tan(elevation), Math.cos(angle) * across];
}
