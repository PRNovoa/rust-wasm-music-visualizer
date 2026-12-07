import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BED_RADIUS, SPECIES, createLayout, type PlantedStem } from '../src/garden/layout.ts';
import type { Band } from '../src/garden/simulation.ts';

const counts = { bass: 12, mid: 20, high: 16 };
const bands: Band[] = ['bass', 'mid', 'high'];
const of = (stems: readonly PlantedStem[], band: Band) => stems.filter((stem) => stem.band === band);

test('the same seed always plants the same garden', () => {
	assert.deepEqual(createLayout(7, counts), createLayout(7, counts));
});

test('a different seed plants a different garden', () => {
	assert.notDeepEqual(createLayout(7, counts), createLayout(8, counts));
});

test('each species gets the requested number of stems, grouped together in order', () => {
	const stems = createLayout(1, counts);
	assert.equal(stems.length, 48);
	assert.deepEqual(stems.map((stem) => stem.band), [
		...Array(12).fill('bass'), ...Array(20).fill('mid'), ...Array(16).fill('high'),
	]);
});

test('the default garden has every species', () => {
	const stems = createLayout(1);
	for (const band of bands) assert.ok(of(stems, band).length > 0, band);
});

test('every stem stands inside the bed and inside its own depth band', () => {
	for (const seed of [1, 2, 3, 99, 2026]) {
		for (const stem of createLayout(seed, counts)) {
			const species = SPECIES[stem.band];
			assert.ok(Math.hypot(stem.x, stem.z) <= BED_RADIUS, `inside the bed: ${JSON.stringify(stem)}`);
			assert.ok(stem.z >= species.depth[0] && stem.z <= species.depth[1], `inside its band: ${JSON.stringify(stem)}`);
		}
	}
});

test('reeds stand at the back and are the tallest; stalks are in front and the shortest', () => {
	const stems = createLayout(5, counts);
	const mean = (band: Band, key: 'z' | 'height') =>
		of(stems, band).reduce((sum, stem) => sum + stem[key], 0) / of(stems, band).length;
	assert.ok(mean('bass', 'z') < mean('mid', 'z') && mean('mid', 'z') < mean('high', 'z'));
	assert.ok(mean('bass', 'height') > mean('mid', 'height') && mean('mid', 'height') > mean('high', 'height'));
});

test('each stem swings near its species frequency, inside what the kernel accepts', () => {
	for (const stem of createLayout(11, counts)) {
		const base = SPECIES[stem.band].frequencyHz;
		assert.ok(Math.abs(stem.frequencyHz - base) <= base * 0.1 + 1e-9);
		assert.ok(stem.frequencyHz >= 0.2 && stem.frequencyHz <= 8);
		assert.ok(stem.height > 0 && stem.tint >= 0 && stem.tint <= 1);
		assert.ok(stem.turn >= 0 && stem.turn < Math.PI * 2);
	}
});

test('plants of one species face different ways', () => {
	const turns = new Set(createLayout(3, counts).map((stem) => stem.turn.toFixed(3)));
	assert.ok(turns.size > 40);
});

test('the bass species is the slowest and the high species the fastest', () => {
	assert.ok(SPECIES.bass.frequencyHz < SPECIES.mid.frequencyHz);
	assert.ok(SPECIES.mid.frequencyHz < SPECIES.high.frequencyHz);
});
