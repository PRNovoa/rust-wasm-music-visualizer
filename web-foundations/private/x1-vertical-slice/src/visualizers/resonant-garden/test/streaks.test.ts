import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GUST_SAMPLES } from '../src/garden/simulation.ts';
import { createStreaks } from '../src/visualizers/streaks.ts';

const calm = new Float32Array(GUST_SAMPLES);
const gale = new Float32Array(GUST_SAMPLES).fill(1);
const read = (streaks: ReturnType<typeof createStreaks>, name: string) =>
	[...(streaks.mesh.geometry.getAttribute(name).array as Float32Array)];
/** Opacity of every vertex: the fourth number of each colour. */
const alphas = (streaks: ReturnType<typeof createStreaks>) => read(streaks, 'color').filter((_, i) => i % 4 === 3);

test('calm air shows no wind and moves nothing', () => {
	const streaks = createStreaks(THREE, 3);
	streaks.flow(calm, 0, 1 / 60, false);
	const before = read(streaks, 'position');
	for (let i = 0; i < 120; i++) streaks.flow(calm, 0, 1 / 60, false);
	assert.deepEqual(read(streaks, 'position'), before);
	assert.ok(alphas(streaks).every((alpha) => alpha === 0));
});

test('wind draws streaks that travel the way it blows', () => {
	for (const [wind, axis] of [[0, 0], [Math.PI / 2, 2]] as const) {
		const streaks = createStreaks(THREE, 3);
		streaks.flow(gale, wind, 1 / 60, false);
		const before = read(streaks, 'position');
		streaks.flow(gale, wind, 1 / 60, false);
		const after = read(streaks, 'position');
		// Most streaks advance; the few that reach the end of the field start again upwind.
		let forward = 0;
		for (let i = axis; i < after.length; i += 3) if (after[i]! > before[i]!) forward++;
		assert.ok(forward > (after.length / 3) * 0.9, `${forward} of ${after.length / 3} vertices advanced`);
		assert.ok(alphas(streaks).some((alpha) => alpha > 0.2), 'some of the wind is visible');
		assert.ok(alphas(streaks).every((alpha) => alpha >= 0 && alpha <= 1));
	}
});

test('each streak narrows to a point at both of its ends and has width between them', () => {
	const streaks = createStreaks(THREE, 3);
	streaks.flow(gale, 0, 1 / 60, false);
	const position = read(streaks, 'position');
	const vertex = (index: number) => position.slice(index * 3, index * 3 + 3);
	const count = position.length / 3;
	// 68 vertices a streak: seventeen cross-sections of four.
	assert.equal(count % 68, 0);
	for (let first = 0; first < count; first += 68) {
		for (const section of [0, 16]) {
			const [a, b, c, d] = [0, 1, 2, 3].map((corner) => vertex(first + section * 4 + corner));
			assert.deepEqual(a, b);
			assert.deepEqual(a, c);
			assert.deepEqual(a, d);
		}
		const [left, right] = [vertex(first + 32), vertex(first + 33)];
		assert.ok(Math.hypot(left[0]! - right[0]!, left[2]! - right[2]!) > 0.02, 'the flat ribbon has width in the middle');
	}
});

test('reduced motion hides the streaks', () => {
	const streaks = createStreaks(THREE, 3);
	streaks.flow(gale, 0, 1 / 60, true);
	assert.equal(streaks.mesh.visible, false);
	streaks.flow(gale, 0, 1 / 60, false);
	assert.equal(streaks.mesh.visible, true);
});

test('the same seed draws the same wind', () => {
	const a = createStreaks(THREE, 3);
	const b = createStreaks(THREE, 3);
	for (const streaks of [a, b]) for (let i = 0; i < 30; i++) streaks.flow(gale, 1, 1 / 60, false);
	assert.deepEqual(read(a, 'position'), read(b, 'position'));
});
