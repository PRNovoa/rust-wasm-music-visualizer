import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_FLOOR, VIEW_TARGET, cameraOffset } from '../src/camera.js';

// Building A, the light's own corner, fills x ≥ 0.2 and z ≤ −5 (curbLeft + walkSide, curbFront − walkFront).
const insideBuildingA = ([x, , z]) => x > 0.2 && z < -5;

test('the camera never enters building A and never goes below the street, at any angle, height or zoom', () => {
  for (const distance of [4, 17.3, 20]) {
    for (let turn = -180; turn <= 180; turn += 1) {
      for (let height = -70; height <= 70; height += 1) {
        const offset = cameraOffset(turn * Math.PI / 180, height * Math.PI / 180, distance);
        const position = offset.map((value, i) => value + VIEW_TARGET[i]);
        assert.ok(!insideBuildingA(position), `inside building A at turn ${turn}°, height ${height}°, distance ${distance}`);
        assert.ok(position[1] >= CAMERA_FLOOR - 1e-9, `below the street at turn ${turn}°, height ${height}°, distance ${distance}`);
      }
    }
  }
});

test('away from building A and above the light the camera keeps its full distance and height angle', () => {
  const [x, y, z] = cameraOffset(-8 * Math.PI / 180, 22 * Math.PI / 180, 17.3);
  assert.ok(Math.abs(Math.hypot(x, y, z) - 17.3) < 1e-9);
  assert.ok(Math.abs(Math.atan2(y, Math.hypot(x, z)) - 22 * Math.PI / 180) < 1e-9);
});
