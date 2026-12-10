import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BED_RADIUS } from '../src/garden/layout.ts';
import type { Features } from '../src/garden/simulation.ts';
import { createWindHistory, distanceAlongWind, strengthAt, WIND_REACH, WIND_SPEED } from '../src/garden/wind.ts';

const silence: Features = { rms: 0, bass: 0, mid: 0, high: 0 };
const loud: Features = { rms: 0.6, bass: 0.9, mid: 0.4, high: 0.2 };
const out: Features = { ...silence };
const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;

/** Feed `features` for `seconds` in frames of `frame` seconds. */
function blow(history: ReturnType<typeof createWindHistory>, features: Features, seconds: number, frame = 1 / 60) {
	for (let i = 0; i < Math.round(seconds / frame); i++) history.push(features, frame);
}

test('with no delay the wind is the sound right now', () => {
	const history = createWindHistory();
	history.push(loud, 1 / 60);
	assert.deepEqual(history.sample(0, out), loud);
});

test('a gust reaches a point only after it has had time to travel there', () => {
	const history = createWindHistory();
	blow(history, loud, 0.5);
	assert.ok(near(history.sample(0.4, out).bass, 0.9, 0.01), 'already there 0.4 s downwind');
	assert.equal(history.sample(0.6, out).bass, 0, 'not yet 0.6 s downwind');
});

test('when the sound stops, the calm travels downwind behind the gust', () => {
	const history = createWindHistory();
	blow(history, loud, 1);
	blow(history, silence, 0.5);
	assert.equal(history.sample(0, out).bass, 0);
	assert.ok(near(history.sample(0.3, out).bass, 0, 0.01), 'calm 0.3 s downwind');
	assert.ok(near(history.sample(0.7, out).bass, 0.9, 0.01), 'still blowing 0.7 s downwind');
});

test('silence in is silence everywhere, exactly', () => {
	const history = createWindHistory();
	blow(history, silence, 3);
	for (const seconds of [0, 0.1, 1, 2.5]) assert.deepEqual(history.sample(seconds, out), silence);
});

test('the same second of sound gives the same wind at any frame rate', () => {
	const slow = createWindHistory();
	const fast = createWindHistory();
	// A level that rises over the second, so a timing error would show.
	for (let i = 0; i < 30; i++) slow.push({ ...silence, bass: (i + 1) / 30 }, 1 / 30);
	for (let i = 0; i < 120; i++) fast.push({ ...silence, bass: (i + 1) / 120 }, 1 / 120);
	for (const seconds of [0.25, 0.5, 0.75]) {
		const a = slow.sample(seconds, { ...silence }).bass;
		const b = fast.sample(seconds, { ...silence }).bass;
		assert.ok(near(a, b, 0.04), `${seconds} s ago: ${a} against ${b}`);
		assert.ok(near(a, 1 - seconds, 0.04), `${seconds} s ago was ${1 - seconds}, got ${a}`);
	}
});

test('reset forgets the wind, and what is older than the record is calm', () => {
	const history = createWindHistory();
	blow(history, loud, 5);
	assert.ok(history.sample(WIND_REACH / WIND_SPEED, out).bass > 0.8, 'the far end of the field is reached');
	assert.equal(history.sample(60, out).bass, 0, 'nothing is remembered for a minute');
	history.reset();
	assert.deepEqual(history.sample(0, out), silence);
	assert.deepEqual(history.sample(0.5, out), silence);
});

test('frames with no time, negative time or broken numbers change nothing', () => {
	const history = createWindHistory();
	blow(history, loud, 0.5);
	const before = { ...history.sample(0.2, out) };
	history.push(silence, 0);
	history.push(silence, -1);
	history.push(silence, Number.NaN);
	assert.deepEqual(history.sample(0.2, out), before);
	history.push({ rms: Number.NaN, bass: Number.POSITIVE_INFINITY, mid: -3, high: 7 }, 1 / 60);
	assert.deepEqual(history.sample(0, out), { rms: 0, bass: 0, mid: 0, high: 1 });
});

test('distance along the wind starts at the upwind edge of the bed and follows the direction', () => {
	assert.ok(near(distanceAlongWind(-BED_RADIUS, 0, 0), 0));
	assert.ok(near(distanceAlongWind(BED_RADIUS, 0, 0), 2 * BED_RADIUS));
	assert.ok(near(distanceAlongWind(0, 0, 1.3), BED_RADIUS));
	// Wind toward +z: a point further along z is further downwind.
	assert.ok(near(distanceAlongWind(0, 2, Math.PI / 2), BED_RADIUS + 2));
	// Upwind of the bed there is no earlier wind to show: it counts as the edge.
	assert.equal(distanceAlongWind(-10, 0, 0), 0);
});

test('a gust profile is read by distance, between its points, and never outside 0..1', () => {
	const gusts = [0, 1, 0.5];
	assert.equal(strengthAt(gusts, 0), 0);
	assert.ok(near(strengthAt(gusts, WIND_REACH / 2), 1));
	assert.ok(near(strengthAt(gusts, WIND_REACH / 4), 0.5));
	assert.ok(near(strengthAt(gusts, WIND_REACH), 0.5));
	assert.ok(near(strengthAt(gusts, WIND_REACH * 3), 0.5), 'past the end is the end');
	assert.equal(strengthAt(gusts, -4), 0, 'before the start is the start');
	assert.equal(strengthAt([], 3), 0);
	assert.equal(strengthAt([Number.NaN, 7], 0), 0);
	assert.equal(strengthAt([Number.NaN, 7], WIND_REACH), 1);
	assert.equal(strengthAt(gusts, Number.NaN), 0);
});
