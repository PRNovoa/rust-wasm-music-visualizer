import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BED_RADIUS, FIELD_RADIUS } from '../src/garden/layout.ts';
import { GUST_SAMPLES } from '../src/garden/simulation.ts';
import { createField, MAX_FIELD_LEAN } from '../src/visualizers/field.ts';
import { groundAt } from '../src/visualizers/terrain.ts';

const calm = new Float32Array(GUST_SAMPLES);
const gale = new Float32Array(GUST_SAMPLES).fill(1);
const positions = (field: ReturnType<typeof createField>) =>
	[...(field.mesh.geometry.getAttribute('position').array as Float32Array)];
/** Every blade has five corners: two on the ground, two in the middle, then the tip. */
const blades = (flat: number[]) => {
	const list: { base: number[][]; middle: number[][]; tip: number[] }[] = [];
	for (let i = 0; i < flat.length; i += 15) {
		list.push({
			base: [flat.slice(i, i + 3), flat.slice(i + 3, i + 6)],
			middle: [flat.slice(i + 6, i + 9), flat.slice(i + 9, i + 12)],
			tip: flat.slice(i + 12, i + 15),
		});
	}
	return list;
};

test('the field grows around the bed, never in it, and stands on the ground', () => {
	const field = createField(THREE, 7);
	const all = blades(positions(field));
	assert.ok(all.length > 1000, `${all.length} blades`);
	for (const blade of all) {
		for (const corner of blade.base) {
			const radius = Math.hypot(corner[0]!, corner[2]!);
			assert.ok(radius > BED_RADIUS && radius < FIELD_RADIUS + 0.5, `base at radius ${radius}`);
		}
		// Both corners of the base are at the height of the land in the middle of the blade.
		const [left, right] = blade.base as [number[], number[]];
		const ground = groundAt((left[0]! + right[0]!) / 2, (left[2]! + right[2]!) / 2);
		assert.ok(Math.abs(left[1]! - ground) < 1e-5 && Math.abs(right[1]! - ground) < 1e-5, `base at height ${left[1]}`);
		assert.ok(blade.tip[1]! > ground + 0.2, 'the tip is above the ground');
	}
});

test('the same seed grows the same field and another seed a different one', () => {
	assert.deepEqual(positions(createField(THREE, 7)), positions(createField(THREE, 7)));
	assert.notDeepEqual(positions(createField(THREE, 7)), positions(createField(THREE, 8)));
});

test('calm air leaves every blade where it grew', () => {
	const field = createField(THREE, 7);
	const rest = positions(field);
	field.blow(calm, 0.7, 12.5, false);
	assert.deepEqual(positions(field), rest);
});

test('wind leans the tips the way it blows and leaves the bases planted', () => {
	for (const [wind, axis] of [[0, 0], [Math.PI / 2, 2]] as const) {
		const field = createField(THREE, 7);
		const rest = blades(positions(field));
		field.blow(gale, wind, 0, false);
		const blown = blades(positions(field));
		blown.forEach((blade, i) => {
			assert.deepEqual(blade.base, rest[i]!.base);
			const moved = blade.tip[axis]! - rest[i]!.tip[axis]!;
			const height = rest[i]!.tip[1]! - rest[i]!.base[0]![1]!;
			assert.ok(moved > 0 && moved <= height * MAX_FIELD_LEAN * 1.3 + 1e-6, `tip moved ${moved} for height ${height}`);
			assert.ok(Math.abs(blade.tip[2 - axis]! - rest[i]!.tip[2 - axis]!) < 1e-6, 'no sideways drift');
			// The middle follows part of the way, so the blade bends.
			const middle = blade.middle[0]![axis]! - rest[i]!.middle[0]![axis]!;
			assert.ok(middle > 0 && middle < moved, `middle moved ${middle}, tip ${moved}`);
		});
	}
});

test('a gust that has only reached the upwind side leans only the grass there', () => {
	const field = createField(THREE, 7);
	const rest = blades(positions(field));
	// Strong at the upwind edge of the bed, calm from a quarter of the reach onward.
	const front = new Float32Array(GUST_SAMPLES);
	front.fill(1, 0, 4);
	field.blow(front, 0, 0, false);
	const blown = blades(positions(field));
	let moved = 0;
	blown.forEach((blade, i) => {
		const shift = blade.tip[0]! - rest[i]!.tip[0]!;
		// x is the distance along this wind: far downwind the gust has not arrived.
		if (rest[i]!.base[0]![0]! > 8) assert.equal(shift, 0);
		if (shift > 0) moved++;
	});
	assert.ok(moved > 100, `${moved} blades moved`);
});

test('reduced motion keeps the field still in any wind', () => {
	const field = createField(THREE, 7);
	const rest = positions(field);
	field.blow(gale, 0, 3, true);
	assert.deepEqual(positions(field), rest);
});

test('the field can be thinned evenly, down to nothing', () => {
	const field = createField(THREE, 7);
	// Counted in triangle corners: 27 for each tuft of three blades.
	const total = field.mesh.geometry.getIndex()!.count;
	assert.equal(field.mesh.geometry.drawRange.count, total);
	field.thin(0.5);
	const half = field.mesh.geometry.drawRange.count;
	assert.ok(Math.abs(half - total / 2) <= 27 && half % 27 === 0, `${half} of ${total}`);
	field.thin(0);
	assert.equal(field.mesh.geometry.drawRange.count, 0);
	assert.equal(field.mesh.visible, false);
});

test('the grass can be dimmed with the sky', () => {
	const field = createField(THREE, 7);
	field.light(0.5);
	assert.ok(Math.abs((field.mesh.material as THREE.MeshBasicMaterial).color.g - 0.5) < 1e-6);
});
