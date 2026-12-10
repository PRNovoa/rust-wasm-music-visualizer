import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPennants } from '../src/visualizers/pennants.ts';

const gale = new Float32Array(32).fill(1);
const place = { x: 2, y: 5, z: -3, length: 2, colour: '#c8322c' };
const points = (pennants: ReturnType<typeof createPennants>) => {
	const flat = [...(pennants.mesh.geometry.getAttribute('position').array as Float32Array)];
	return Array.from({ length: flat.length / 3 }, (_, i) => flat.slice(i * 3, i * 3 + 3) as [number, number, number]);
};
/** The free end of the cloth: its last cross-section, where both edges meet in a point. */
const fly = (pennants: ReturnType<typeof createPennants>) => points(pennants).at(-1)!;

test('in calm air a pennant hangs straight down from where it is tied', () => {
	const pennants = createPennants(THREE, [place]);
	for (const calm of [new Float32Array(32), []]) {
		pennants.wave(calm, 0.7, 3, false);
		const [x, y, z] = fly(pennants);
		assert.ok(Math.abs(x - place.x) < 1e-5 && Math.abs(z - place.z) < 1e-5);
		assert.ok(Math.abs(y - (place.y - place.length)) < 1e-5);
	}
});

test('in wind it streams out the way the wind blows, whatever that way is', () => {
	const pennants = createPennants(THREE, [place]);
	for (const wind of [0, Math.PI / 2, 2.5]) {
		pennants.wave(gale, wind, 0, false);
		const [x, y, z] = fly(pennants);
		const along = (x - place.x) * Math.cos(wind) + (z - place.z) * Math.sin(wind);
		assert.ok(along > place.length * 0.9, `streamed ${along}`);
		assert.ok(Math.abs(y - place.y) < 0.05, 'level');
	}
});

test('it ripples only in wind, the cloth keeps its length and stays tied to the pole', () => {
	const pennants = createPennants(THREE, [place]);
	pennants.wave(gale, 0, 0, false);
	const early = points(pennants);
	pennants.wave(gale, 0, 0.2, false);
	const later = points(pennants);
	assert.notDeepEqual(later, early);
	// The middle of the first cross-section is the knot.
	const knot = [0, 1, 2].map((axis) => (later[0]![axis]! + later[1]![axis]!) / 2);
	assert.ok(Math.hypot(knot[0]! - place.x, knot[1]! - place.y, knot[2]! - place.z) < 1e-5);
	const [x, , z] = later.at(-1)!;
	assert.ok(Math.hypot(x - place.x, z - place.z) < place.length * 1.05);
});

test('reduced motion leaves every pennant hanging, each in its own colour', () => {
	const pennants = createPennants(THREE, [place, { ...place, x: -4, colour: '#3c5fc0' }]);
	// A hanging cloth still turns to lie along the wind's direction, so compare at the same one.
	pennants.wave([], 1, 0, false);
	const hanging = points(pennants);
	pennants.wave(gale, 1, 5, true);
	assert.deepEqual(points(pennants), hanging);
	const colour = pennants.mesh.geometry.getAttribute('color');
	assert.ok(colour.getX(0) > colour.getZ(0), 'the first is red');
	assert.ok(colour.getZ(colour.count - 1) > colour.getX(colour.count - 1), 'the second is blue');
});
