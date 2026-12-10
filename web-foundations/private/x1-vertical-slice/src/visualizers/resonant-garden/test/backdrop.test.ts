import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FIELD_RADIUS, GROUND_RADIUS } from '../src/garden/layout.ts';
import { createBackdrop, HAZE, SKY_RADIUS, SUN_DIRECTION } from '../src/visualizers/backdrop.ts';
import { GROUND_Y } from '../src/visualizers/resonant-garden.ts';
import { groundAt } from '../src/visualizers/terrain.ts';

const part = <T extends THREE.Object3D>(backdrop: ReturnType<typeof createBackdrop>, name: string) =>
	backdrop.group.getObjectByName(name) as T;
/** Largest and smallest distance from the vertical axis, and height range, of a mesh's vertices in the world. */
function extent(mesh: THREE.Mesh) {
	mesh.updateWorldMatrix(true, false);
	const position = mesh.geometry.getAttribute('position');
	const point = new THREE.Vector3();
	const result = { near: Infinity, far: 0, low: Infinity, high: -Infinity };
	for (let i = 0; i < position.count; i++) {
		point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
		const radius = Math.hypot(point.x, point.z);
		result.near = Math.min(result.near, radius);
		result.far = Math.max(result.far, radius);
		result.low = Math.min(result.low, point.y);
		result.high = Math.max(result.high, point.y);
	}
	return result;
}

test('the sky is seen from inside, is not fogged and encloses everything else', () => {
	const backdrop = createBackdrop(THREE, 5);
	const sky = part<THREE.Mesh>(backdrop, 'Sky');
	const material = sky.material as THREE.MeshBasicMaterial;
	assert.equal(material.side, THREE.BackSide);
	assert.equal(material.fog, false);
	for (const name of ['Meadow', 'Hills', 'Clouds']) {
		assert.ok(extent(part<THREE.Mesh>(backdrop, name)).far < SKY_RADIUS, `${name} is inside the sky`);
	}
});

test('at the horizon the sky is the colour of the haze, so the ground meets it without a line', () => {
	const backdrop = createBackdrop(THREE, 5);
	const sky = part<THREE.Mesh>(backdrop, 'Sky');
	const position = sky.geometry.getAttribute('position');
	const colour = sky.geometry.getAttribute('color');
	const haze = new THREE.Color(HAZE);
	let checked = 0;
	for (let i = 0; i < position.count; i++) {
		if (Math.abs(position.getY(i)) > 1e-3) continue;
		checked++;
		assert.ok(Math.abs(colour.getX(i) - haze.r) < 1e-4 && Math.abs(colour.getY(i) - haze.g) < 1e-4 && Math.abs(colour.getZ(i) - haze.b) < 1e-4);
	}
	assert.ok(checked > 8, `${checked} vertices on the horizon`);
});

test('the sun stands low in its direction, and the sky is brightest around it', () => {
	const backdrop = createBackdrop(THREE, 5);
	const sun = part<THREE.Mesh>(backdrop, 'Sun');
	const direction = sun.position.clone().normalize();
	const expected = new THREE.Vector3(...SUN_DIRECTION).normalize();
	assert.ok(direction.distanceTo(expected) < 1e-6);
	const elevation = Math.asin(direction.y) * 180 / Math.PI;
	assert.ok(elevation > 5 && elevation < 30, `sun ${elevation}° above the horizon`);
	assert.ok(sun.position.length() < SKY_RADIUS);
	// Same height in the sky, toward the sun and away from it.
	const sky = part<THREE.Mesh>(backdrop, 'Sky');
	const position = sky.geometry.getAttribute('position');
	const colour = sky.geometry.getAttribute('color');
	const brightness = (toward: boolean) => {
		let best = -2;
		let value = 0;
		const point = new THREE.Vector3();
		for (let i = 0; i < position.count; i++) {
			point.fromBufferAttribute(position, i).normalize();
			if (Math.abs(point.y - expected.y) > 0.08) continue;
			const facing = (toward ? 1 : -1) * (point.x * expected.x + point.z * expected.z);
			if (facing > best) { best = facing; value = colour.getX(i) + colour.getY(i) + colour.getZ(i); }
		}
		return value;
	};
	assert.ok(brightness(true) > brightness(false) * 1.2, `${brightness(true)} against ${brightness(false)}`);
});

test('the meadow starts at the edge of the bed, the hills stand beyond the field, the clouds above the hills', () => {
	const backdrop = createBackdrop(THREE, 5);
	const meadow = extent(part<THREE.Mesh>(backdrop, 'Meadow'));
	const hills = extent(part<THREE.Mesh>(backdrop, 'Hills'));
	const clouds = extent(part<THREE.Mesh>(backdrop, 'Clouds'));
	assert.ok(meadow.low < GROUND_Y - 0.3 && meadow.high > GROUND_Y + 0.3, 'the meadow rolls above and below the level of the bed');
	assert.ok(meadow.far > hills.far, 'the ground runs on behind the hills');
	assert.ok(hills.near > FIELD_RADIUS + 10, `hills from ${hills.near}`);
	assert.ok(Math.abs(hills.low - GROUND_Y) < 1e-4 && hills.high > GROUND_Y + 2, 'hills rise from the ground');
	assert.ok(clouds.low > hills.high, `clouds from ${clouds.low}, hills to ${hills.high}`);
});

test('the same seed gives the same hills and clouds', () => {
	const read = (name: string, seed: number) =>
		[...(part<THREE.Mesh>(createBackdrop(THREE, seed), name).geometry.getAttribute('position').array as Float32Array)];
	for (const name of ['Hills', 'Clouds']) {
		assert.deepEqual(read(name, 5), read(name, 5));
		assert.notDeepEqual(read(name, 5), read(name, 6));
	}
});

test('drift turns only the clouds, and brightness lights the sky and sun without changing the haze line', () => {
	const backdrop = createBackdrop(THREE, 5);
	backdrop.drift(0.3);
	assert.ok(Math.abs(part(backdrop, 'Clouds').rotation.y - 0.3) < 1e-9);
	for (const name of ['Sky', 'Sun', 'Hills', 'Meadow']) assert.equal(part(backdrop, name).rotation.y, 0, name);
	const sky = part<THREE.Mesh>(backdrop, 'Sky').material as THREE.MeshBasicMaterial;
	backdrop.light(0.5);
	assert.ok(Math.abs(sky.color.r - 0.5) < 1e-6);
	backdrop.light(1);
	assert.ok(Math.abs(sky.color.r - 1) < 1e-6);
});

test('the meadow lies on the land: level at the rim of the bed, and at the height of the terrain everywhere', () => {
	const meadow = part<THREE.Mesh>(createBackdrop(THREE, 5), 'Meadow');
	const position = meadow.geometry.getAttribute('position');
	for (let i = 0; i < position.count; i++) {
		const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
		assert.ok(Math.abs(y - groundAt(x, z)) < 1e-4);
		if (Math.hypot(x, z) < GROUND_RADIUS + 1e-3) assert.ok(Math.abs(y - GROUND_Y) < 1e-6, 'meets the bed');
	}
});
