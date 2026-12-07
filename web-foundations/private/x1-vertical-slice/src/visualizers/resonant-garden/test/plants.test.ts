import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
	BUD_CENTRE, budGeometry, grassGeometry, reedGeometry, stalkGeometry,
} from '../src/visualizers/plants.ts';

const shapes = {
	reed: reedGeometry(THREE),
	grass: grassGeometry(THREE),
	stalk: stalkGeometry(THREE),
	bud: budGeometry(THREE),
};
const plants = [shapes.reed, shapes.grass, shapes.stalk];

function box(geometry: THREE.BufferGeometry) {
	geometry.computeBoundingBox();
	return geometry.boundingBox!;
}

test('every plant grows from the origin and is one unit tall', () => {
	for (const [name, geometry] of Object.entries(shapes)) {
		if (name === 'bud') continue;
		const { min, max } = box(geometry);
		// A leaf leaves the ground at a slight angle, so a corner of its base dips a hair below it.
		assert.ok(Math.abs(min.y) < 0.01, `${name} starts on the ground, not at ${min.y}`);
		assert.ok(max.y > 0.9 && max.y <= 1, `${name} is ${max.y} tall`);
		// The base stays near the origin so a plant pivots where it is planted.
		const position = geometry.getAttribute('position');
		for (let i = 0; i < position.count; i++) {
			if (position.getY(i) < 0.01) assert.ok(Math.hypot(position.getX(i), position.getZ(i)) < 0.05, name);
		}
	}
});

test('plants are wider than a stick: they lean and spread away from the vertical', () => {
	for (const geometry of plants) {
		const { min, max } = box(geometry);
		assert.ok(Math.max(max.x - min.x, max.z - min.z) > 0.15);
	}
});

test('every shape has finite positions, unit normals and a colour for each vertex', () => {
	for (const [name, geometry] of Object.entries(shapes)) {
		const position = geometry.getAttribute('position');
		const normal = geometry.getAttribute('normal');
		const colour = geometry.getAttribute('color');
		assert.ok(position.count > 0 && geometry.index!.count % 3 === 0, name);
		assert.equal(normal.count, position.count, name);
		assert.equal(colour.count, position.count, name);
		for (const value of [...position.array, ...colour.array]) assert.ok(Number.isFinite(value), name);
		for (let i = 0; i < normal.count; i++) {
			const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
			assert.ok(Math.abs(length - 1) < 1e-3, `${name} normal ${i} has length ${length}`);
		}
	}
});

test('surfaces face outward, so they are lit from outside', () => {
	const position = shapes.bud.getAttribute('position');
	const normal = shapes.bud.getAttribute('normal');
	const centre = new THREE.Vector3(...BUD_CENTRE);
	let outward = 0;
	for (let i = 0; i < position.count; i++) {
		const from = new THREE.Vector3().fromBufferAttribute(position, i).sub(centre);
		if (from.dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > 0) outward++;
	}
	assert.equal(outward, position.count);
});

test('the bud hangs from the end of the stalk, inside the same unit box', () => {
	const bud = box(shapes.bud);
	const stalk = box(shapes.stalk);
	assert.ok(bud.max.y <= stalk.max.y && bud.min.y > 0.5);
	// The bud touches the stalk: some stalk vertex lies inside the bud's box, slightly grown.
	const position = shapes.stalk.getAttribute('position');
	const reach = bud.clone().expandByScalar(0.02);
	let touching = false;
	for (let i = 0; i < position.count; i++) {
		if (reach.containsPoint(new THREE.Vector3().fromBufferAttribute(position, i))) touching = true;
	}
	assert.ok(touching);
});

test('building a shape twice gives the same shape', () => {
	assert.deepEqual([...grassGeometry(THREE).getAttribute('position').array], [...shapes.grass.getAttribute('position').array]);
});
