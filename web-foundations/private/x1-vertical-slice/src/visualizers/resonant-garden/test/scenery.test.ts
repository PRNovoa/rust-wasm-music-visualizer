import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FIELD_RADIUS, GROUND_RADIUS } from '../src/garden/layout.ts';
import { SKY_RADIUS } from '../src/visualizers/backdrop.ts';
import { createScenery } from '../src/visualizers/scenery.ts';
import { CASTLE, groundAt, inWater, POND, RUIN, WATER_Y, WINDMILL } from '../src/visualizers/terrain.ts';

const gale = new Float32Array(32).fill(1);
const named = <T extends THREE.Object3D>(scenery: ReturnType<typeof createScenery>, name: string) => scenery.group.getObjectByName(name) as T;
const flat = (mesh: THREE.Mesh) => [...(mesh.geometry.getAttribute('position').array as Float32Array)];

test('the world is five meshes, however much stands in it', () => {
	const scenery = createScenery(THREE, 11);
	assert.deepEqual(scenery.group.children.map((child) => child.name), ['Mountains', 'Moon', 'Landmarks', 'Sails', 'Pennants']);
});

test('nothing is built on the bed, and the castle rises well above its hill', () => {
	const position = named<THREE.Mesh>(createScenery(THREE, 11), 'Landmarks').geometry.getAttribute('position');
	let castleTop = -Infinity;
	for (let i = 0; i < position.count; i++) {
		const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
		assert.ok(Math.hypot(x, z) > GROUND_RADIUS, `a corner at ${x}, ${z}`);
		if (Math.hypot(x - CASTLE[0], z - CASTLE[1]) < 3) castleTop = Math.max(castleTop, y);
	}
	assert.ok(castleTop > groundAt(...CASTLE) + 6, `castle to ${castleTop}`);
	assert.ok(Math.hypot(...CASTLE) > FIELD_RADIUS, 'the castle is beyond the field');
});

test('the same seed builds the same world', () => {
	const build = () => flat(named<THREE.Mesh>(createScenery(THREE, 11), 'Landmarks'));
	assert.deepEqual(build(), build());
});

test('the mountains stand at the edge of the world, inside the sky, and the moon above them', () => {
	const scenery = createScenery(THREE, 11);
	const position = named<THREE.Mesh>(scenery, 'Mountains').geometry.getAttribute('position');
	let highest = -Infinity;
	for (let i = 0; i < position.count; i++) {
		const radius = Math.hypot(position.getX(i), position.getZ(i));
		assert.ok(radius > 60 && radius < SKY_RADIUS);
		highest = Math.max(highest, position.getY(i));
	}
	assert.ok(highest > 6, `peaks to ${highest}`);
	const moon = named<THREE.Mesh>(scenery, 'Moon');
	assert.ok(moon.position.length() < SKY_RADIUS && moon.position.y > highest);
});

test('the sails turn with the wind where the mill stands, faster in more of it, and rest in calm', () => {
	const scenery = createScenery(THREE, 11);
	const sails = named<THREE.Mesh>(scenery, 'Sails');
	assert.ok(Math.hypot(sails.position.x - WINDMILL[0], sails.position.z - WINDMILL[1]) < 2);
	const turnedBy = (gusts: ArrayLike<number>, still = false) => {
		const before = sails.rotation.z;
		scenery.blow(gusts, 0, 0, 0.5, still);
		return Math.abs(sails.rotation.z - before);
	};
	const full = turnedBy(gale);
	assert.ok(full > 0.5);
	const half = turnedBy(new Float32Array(32).fill(0.5));
	assert.ok(half > 0 && half < full);
	assert.equal(turnedBy(new Float32Array(32)), 0);
	assert.equal(turnedBy([]), 0);
	assert.equal(turnedBy(gale, true), 0, 'reduced motion');
});

test('the pennants follow the wind and hang under reduced motion', () => {
	const scenery = createScenery(THREE, 11);
	const pennants = named<THREE.Mesh>(scenery, 'Pennants');
	const hanging = flat(pennants);
	scenery.blow(gale, 0, 1, 0.1, false);
	assert.notDeepEqual(flat(pennants), hanging);
	scenery.blow(gale, 0, 2, 0.1, true);
	assert.deepEqual(flat(pennants), hanging);
});

test('what no light reaches is dimmed with the sky', () => {
	const scenery = createScenery(THREE, 11);
	const mountains = named<THREE.Mesh>(scenery, 'Mountains').material as THREE.MeshBasicMaterial;
	const moon = named<THREE.Mesh>(scenery, 'Moon').material as THREE.MeshBasicMaterial;
	const bright = moon.color.r;
	scenery.light(0.5);
	assert.ok(Math.abs(mountains.color.r - 0.5) < 1e-6);
	assert.ok(Math.abs(moon.color.r - bright * 0.5) < 1e-6);
});

test('the country is built on every side of the garden, not only behind it', () => {
	const scenery = createScenery(THREE, 11);
	const landmarks = named<THREE.Mesh>(scenery, 'Landmarks');
	// Only what is always drawn: the smaller and the wild things are left out.
	scenery.thin(0);
	const position = landmarks.geometry.getAttribute('position');
	/** The highest thing built in each quarter of the compass, measured from the ground it stands on. */
	const tallest = [0, 0, 0, 0];
	for (let i = 0; i < landmarks.geometry.drawRange.count; i++) {
		const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
		const quarter = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 4) % 4;
		tallest[quarter] = Math.max(tallest[quarter]!, y - groundAt(x, z));
	}
	for (const [quarter, height] of tallest.entries()) assert.ok(height > 1.5, `quarter ${quarter} has nothing taller than ${height}`);
});

test('every cottage has a chimney for its smoke, above its roof and clear of the bed', () => {
	const scenery = createScenery(THREE, 11);
	assert.ok(scenery.chimneys.length >= 15, `${scenery.chimneys.length} chimneys`);
	const position = named<THREE.Mesh>(scenery, 'Landmarks').geometry.getAttribute('position');
	for (const chimney of scenery.chimneys) {
		assert.ok(Math.hypot(chimney.x, chimney.z) > FIELD_RADIUS * 0.6, 'far enough not to stand over the camera');
		// The stone of the chimney itself ends where the smoke starts.
		let below = -Infinity;
		for (let i = 0; i < position.count; i++) {
			if (Math.hypot(position.getX(i) - chimney.x, position.getZ(i) - chimney.z) < 0.2 * chimney.size) below = Math.max(below, position.getY(i));
		}
		assert.ok(Math.abs(below - chimney.y) < 0.02, `chimney ends at ${below}, smoke starts at ${chimney.y}`);
	}
});

test('the ruin stands on its rise and the pond lies level in its hollow', () => {
	const position = named<THREE.Mesh>(createScenery(THREE, 11), 'Landmarks').geometry.getAttribute('position');
	let ruinTop = -Infinity;
	let water = 0;
	for (let i = 0; i < position.count; i++) {
		const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
		if (Math.hypot(x - RUIN[0], z - RUIN[1]) < 2) ruinTop = Math.max(ruinTop, y);
		if (Math.abs(y - WATER_Y) < 1e-4 && Math.hypot(x - POND[0], z - POND[1]) < 3.5) water++;
		// Nothing wild grows in the water: whatever stands there belongs to the pond.
		if (inWater(x, z) && Math.hypot(x - POND[0], z - POND[1]) < 1.5) assert.ok(y < WATER_Y + 0.15, `something at ${x}, ${z} stands ${y - WATER_Y} out of the water`);
	}
	assert.ok(ruinTop > groundAt(...RUIN) + 4, `ruin to ${ruinTop - groundAt(...RUIN)} above its rise`);
	assert.ok(water > 50, `${water} corners of water`);
});

test('fewer smaller and wild things can be drawn, always whole, and none leaves what is built', () => {
	const scenery = createScenery(THREE, 11);
	const geometry = named<THREE.Mesh>(scenery, 'Landmarks').geometry;
	const all = geometry.drawRange.count === Infinity ? geometry.getAttribute('position').count : geometry.drawRange.count;
	scenery.thin(0);
	const built = geometry.drawRange.count;
	scenery.thin(0.5);
	const half = geometry.drawRange.count;
	scenery.thin(1);
	assert.equal(geometry.drawRange.count, geometry.getAttribute('position').count);
	assert.ok(built > 0 && built < half && half < all, `${built}, ${half}, ${all}`);
	// Whole triangles only.
	for (const count of [built, half]) assert.equal(count % 3, 0);
});
