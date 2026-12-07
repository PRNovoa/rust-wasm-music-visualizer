import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BED_RADIUS, FIELD_RADIUS } from '../src/garden/layout.ts';
import { createFlowers } from '../src/visualizers/flowers.ts';
import { groundAt } from '../src/visualizers/terrain.ts';

const gale = new Float32Array(32).fill(1);
const corners = (flowers: ReturnType<typeof createFlowers>) => {
	const flat = [...(flowers.mesh.geometry.getAttribute('position').array as Float32Array)];
	// Fourteen corners a flower: two at the foot of the stem, its top, and eleven for the head.
	const list: number[][][] = [];
	for (let i = 0; i < flat.length; i += 42) {
		list.push(Array.from({ length: 14 }, (_, corner) => flat.slice(i + corner * 3, i + corner * 3 + 3)));
	}
	return list;
};

test('flowers grow in the meadow, never in the bed, with their feet on the land', () => {
	const all = corners(createFlowers(THREE, 3));
	assert.ok(all.length > 500, `${all.length} flowers`);
	for (const flower of all) {
		const [left, right, top] = flower as [number[], number[], number[]];
		const x = (left[0]! + right[0]!) / 2;
		const radius = Math.hypot(x, left[2]!);
		assert.ok(radius > BED_RADIUS && radius < FIELD_RADIUS + 1, `at radius ${radius}`);
		assert.ok(Math.abs(left[1]! - groundAt(x, left[2]!)) < 1e-5);
		assert.ok(top[1]! > left[1]! + 0.5, 'tall enough to show above the grass');
	}
});

test('the same seed plants the same flowers, and they come in more than one colour', () => {
	assert.deepEqual(corners(createFlowers(THREE, 3)), corners(createFlowers(THREE, 3)));
	const colour = createFlowers(THREE, 3).mesh.geometry.getAttribute('color');
	const heads = new Set<string>();
	// Corner 4 of every flower is the end of a petal.
	for (let i = 4; i < colour.count; i += 14) heads.add([colour.getX(i), colour.getY(i), colour.getZ(i)].join());
	assert.ok(heads.size >= 3, `${heads.size} colours`);
});

test('wind leans a flower the way it blows: the foot stays and the head moves in one piece', () => {
	const flowers = createFlowers(THREE, 3);
	const rest = corners(flowers);
	flowers.blow(gale, 0, 0, false);
	corners(flowers).forEach((flower, i) => {
		assert.deepEqual(flower.slice(0, 2), rest[i]!.slice(0, 2));
		const moved = flower[2]![0]! - rest[i]![2]![0]!;
		assert.ok(moved > 0, `top moved ${moved}`);
		for (let corner = 3; corner < 14; corner++) {
			assert.ok(Math.abs(flower[corner]![0]! - rest[i]![corner]![0]! - moved) < 1e-5, 'head moves with the stem');
			assert.ok(Math.abs(flower[corner]![2]! - rest[i]![corner]![2]!) < 1e-6, 'no sideways drift');
		}
	});
});

test('calm air and reduced motion leave the flowers at rest', () => {
	const flowers = createFlowers(THREE, 3);
	const rest = corners(flowers);
	flowers.blow(gale, 1, 2, false);
	flowers.blow(new Float32Array(32), 1, 3, false);
	assert.deepEqual(corners(flowers), rest);
	flowers.blow(gale, 1, 2, false);
	flowers.blow(gale, 1, 4, true);
	assert.deepEqual(corners(flowers), rest);
});

test('the flowers can be thinned, hidden and dimmed', () => {
	const flowers = createFlowers(THREE, 3);
	const total = flowers.mesh.geometry.getIndex()!.count;
	flowers.thin(0.5);
	assert.ok(Math.abs(flowers.mesh.geometry.drawRange.count - total / 2) <= 18);
	flowers.thin(0);
	assert.equal(flowers.mesh.visible, false);
	flowers.light(0.5);
	assert.ok(Math.abs((flowers.mesh.material as THREE.MeshBasicMaterial).color.r - 0.5) < 1e-6);
});

test('a head is five petals round a middle of another colour that sits on the top of the stem', () => {
	const flowers = createFlowers(THREE, 3);
	const colour = flowers.mesh.geometry.getAttribute('color');
	for (const [flower, corner] of corners(flowers).entries()) {
		assert.deepEqual(corner[3], corner[2], 'the middle is the top of the stem');
		const ends = corner.slice(4);
		assert.equal(ends.length, 10);
		const reach = ends.map((end) => Math.hypot(end[0]! - corner[3]![0]!, end[2]! - corner[3]![2]!));
		assert.ok(Math.max(...reach) - Math.min(...reach) < 1e-5 && reach[0]! > 0.05, 'petals of one length');
		const middle = flower * 14 + 3;
		const differs = [0, 1, 2].some((channel) => Math.abs(colour.getComponent(middle, channel) - colour.getComponent(middle + 1, channel)) > 0.05);
		assert.ok(differs, 'the middle is not the colour of the petals');
	}
});
