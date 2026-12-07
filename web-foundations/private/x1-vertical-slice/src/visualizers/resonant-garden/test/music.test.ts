import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** The garden's own music, as `scripts/generate-music.py` wrote it. */
const file = readFileSync(new URL('../public/audio/meadow-dance.wav', import.meta.url));
const rate = file.readUInt32LE(24);
const samples = new Int16Array(file.buffer, file.byteOffset + 44, (file.length - 44) / 2);

test('the music is a plain mono file of 24 bars, 36 seconds, that browsers can decode', () => {
	assert.equal(file.toString('ascii', 0, 4), 'RIFF');
	assert.equal(file.toString('ascii', 8, 12), 'WAVE');
	assert.equal(file.readUInt16LE(20), 1, 'plain PCM');
	assert.equal(file.readUInt16LE(22), 1, 'one channel');
	assert.equal(file.readUInt16LE(34), 16, 'sixteen bits');
	assert.equal(samples.length / rate, 36);
});

test('it is never silent for a whole bar, never clips, and its end runs into its beginning', () => {
	const bar = rate * 1.5;
	for (let start = 0; start < samples.length; start += bar) {
		let loudest = 0;
		for (let i = start; i < start + bar; i++) loudest = Math.max(loudest, Math.abs(samples[i]!));
		assert.ok(loudest > 3000, `bar ${start / bar} peaks at ${loudest}`);
	}
	let peak = 0;
	let step = 0;
	for (let i = 0; i < samples.length; i++) {
		peak = Math.max(peak, Math.abs(samples[i]!));
		if (i > 0) step = Math.max(step, Math.abs(samples[i]! - samples[i - 1]!));
	}
	assert.ok(peak < 32000 && peak > 20000, `peak ${peak}`);
	// Looping must not click: the jump from the last sample to the first is no larger than the jumps inside the piece.
	assert.ok(Math.abs(samples[0]! - samples.at(-1)!) <= step, `seam ${samples[0]! - samples.at(-1)!}, largest step inside ${step}`);
});
