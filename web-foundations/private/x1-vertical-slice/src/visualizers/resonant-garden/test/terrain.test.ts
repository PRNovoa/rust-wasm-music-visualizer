import assert from 'node:assert/strict';
import test from 'node:test';
import { BED_RADIUS, GROUND_RADIUS, GROUND_Y } from '../src/garden/layout.ts';
import { CASTLE, groundAt, heightAt, inWater, POND, RUIN, WATER_Y, WINDMILL } from '../src/visualizers/terrain.ts';

test('the bed is flat, so the plants of the garden stand where the layout put them', () => {
	for (let angle = 0; angle < 6.28; angle += 0.3) {
		for (const radius of [0, BED_RADIUS, GROUND_RADIUS]) {
			assert.equal(heightAt(Math.cos(angle) * radius, Math.sin(angle) * radius), 0);
		}
	}
});

test('the meadow rolls: it has rises and dips, gentle near the bed and larger in the field', () => {
	const range = (radius: number) => {
		const heights = [];
		for (let angle = 0; angle < 6.28; angle += 0.05) heights.push(heightAt(Math.cos(angle) * radius, Math.sin(angle) * radius));
		return { low: Math.min(...heights), high: Math.max(...heights) };
	};
	const near = range(8);
	const far = range(22);
	assert.ok(near.high - near.low > 0.1, JSON.stringify(near));
	assert.ok(near.high < 0.5 && near.low > -0.5, 'gentle near the bed, where the camera moves');
	assert.ok(far.high - far.low > 1, JSON.stringify(far));
});

test('the land is flat again where the hills begin, and never changes abruptly', () => {
	for (let angle = 0; angle < 6.28; angle += 0.1) {
		assert.ok(Math.abs(heightAt(Math.cos(angle) * 40, Math.sin(angle) * 40)) < 0.2);
	}
	for (let x = -40; x < 40; x += 0.25) {
		assert.ok(Math.abs(heightAt(x + 0.25, 3) - heightAt(x, 3)) < 0.2, `step at ${x}`);
	}
});

test('the castle and the windmill stand on rises of their own', () => {
	assert.ok(heightAt(...CASTLE) > 2);
	assert.ok(heightAt(...WINDMILL) > heightAt(WINDMILL[0] + 8, WINDMILL[1]) );
	assert.equal(groundAt(0, 0), GROUND_Y);
});

test('the ruin stands on a rise, and the pond lies in a hollow that holds its water', () => {
	assert.ok(heightAt(...RUIN) > heightAt(RUIN[0] + 9, RUIN[1]) + 1);
	assert.ok(WATER_Y > groundAt(...POND), 'water over the bottom');
	assert.ok(inWater(...POND));
	let wet = 0;
	// The shore is where the ground comes up through the water: a closed line round the middle.
	for (let step = 0; step < 16; step++) {
		const angle = (step / 16) * Math.PI * 2;
		for (let away = 0; away < 6; away += 0.25) {
			const [x, z] = [POND[0] + Math.cos(angle) * away, POND[1] + Math.sin(angle) * away];
			if (inWater(x, z)) { wet++; assert.ok(groundAt(x, z) < WATER_Y); }
			if (away >= 4) assert.equal(inWater(x, z), false, `dry ${away} from the middle`);
		}
	}
	assert.ok(wet > 60, `${wet} wet places`);
	assert.equal(inWater(0, 0), false);
});
