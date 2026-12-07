import { BED_RADIUS, FIELD_RADIUS } from './layout.ts';
import type { Features } from './simulation.ts';

/**
 * Wind. The sound enters the garden at its upwind edge and travels across it, so a
 * plant further downwind feels the same gust later. This module remembers the last
 * few seconds of sound so that "later" can be looked up.
 */

/** How fast a gust crosses the field, in scene units per second. Designed. */
export const WIND_SPEED = 9;
/** From the upwind edge of the bed to the far downwind end of the field. */
export const WIND_REACH = BED_RADIUS + FIELD_RADIUS;

/**
 * The record is kept at a fixed rate, whatever the frame rate, so the same second of
 * sound gives the same wind on any screen, and looking back is plain index arithmetic.
 */
const SAMPLES_PER_SECOND = 120;
const STEP = 1 / SAMPLES_PER_SECOND;
/** Enough samples for a gust to cross the whole field, plus two to interpolate at the end. */
const CAPACITY = Math.ceil((WIND_REACH / WIND_SPEED) * SAMPLES_PER_SECOND) + 2;
const CHANNELS = ['rms', 'bass', 'mid', 'high'] as const;

/** A reading the page can trust: 0..1, and silence for anything that is not a number. */
const unit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/**
 * How far downwind a point is, measured from the upwind edge of the bed.
 * `windRadians` is the direction the wind blows toward; 0 is +x. A point upwind of
 * the bed counts as the edge: no earlier wind exists to show there.
 */
export function distanceAlongWind(x: number, z: number, windRadians: number): number {
	return Math.max(0, x * Math.cos(windRadians) + z * Math.sin(windRadians) + BED_RADIUS);
}

/**
 * Strength of the wind `distance` downwind of the bed's upwind edge, read from a gust
 * profile: evenly spaced strengths from that edge to `WIND_REACH`. Anything that is not
 * a number counts as calm.
 */
export function strengthAt(gusts: ArrayLike<number>, distance: number): number {
	if (gusts.length === 0 || !Number.isFinite(distance)) return 0;
	const position = Math.min(1, Math.max(0, distance / WIND_REACH)) * (gusts.length - 1);
	const whole = Math.floor(position);
	const near = unit(gusts[whole]!);
	const far = unit(gusts[Math.min(whole + 1, gusts.length - 1)]!);
	return near + (far - near) * (position - whole);
}

export interface WindHistory {
	/** Record `features` as the wind entering now, `deltaSeconds` after the previous call. */
	push(features: Readonly<Features>, deltaSeconds: number): void;
	/** The wind as it entered `seconds` ago, written into `out`. Calm before the record began. */
	sample(seconds: number, out: Features): Features;
	/** Forget everything: used on seek, reset and a new track. */
	reset(): void;
}

export function createWindHistory(): WindHistory {
	// One ring of samples per channel. `head` is the newest sample; older ones follow it.
	const record = CHANNELS.map(() => new Float32Array(CAPACITY));
	let head = 0;
	let count = 0;
	/** Seconds between the newest sample and now. */
	let sinceSample = 0;
	const now: Features = { rms: 0, bass: 0, mid: 0, high: 0 };
	const before: Features = { rms: 0, bass: 0, mid: 0, high: 0 };

	/** Value of one channel `back` samples behind the newest; calm if the record is shorter. */
	const at = (channel: number, back: number) =>
		(back < count ? record[channel]![(head - back + CAPACITY) % CAPACITY]! : 0);

	return {
		push(features, deltaSeconds) {
			// Also false for NaN, so a broken frame changes nothing.
			if (!(deltaSeconds > 0)) return;
			for (const name of CHANNELS) {
				before[name] = now[name];
				now[name] = unit(features[name]);
			}
			// Take every sample that falls inside this frame. The sound is assumed to have
			// moved in a straight line from the previous frame's reading to this one.
			let offset = STEP - sinceSample;
			while (offset <= deltaSeconds) {
				const share = offset / deltaSeconds;
				head = (head + 1) % CAPACITY;
				count = Math.min(count + 1, CAPACITY);
				for (let channel = 0; channel < CHANNELS.length; channel++) {
					const name = CHANNELS[channel]!;
					record[channel]![head] = before[name] + (now[name] - before[name]) * share;
				}
				offset += STEP;
			}
			sinceSample = deltaSeconds - (offset - STEP);
		},
		sample(seconds, out) {
			// Position in the record, in samples behind the newest one.
			const back = (seconds - sinceSample) / STEP;
			for (let channel = 0; channel < CHANNELS.length; channel++) {
				const name = CHANNELS[channel]!;
				if (!(seconds > 0)) {
					out[name] = now[name];
				} else if (back < 0) {
					// Newer than the newest sample: between it and the reading of this frame.
					const newest = at(channel, 0);
					out[name] = now[name] + (newest - now[name]) * (seconds / sinceSample);
				} else {
					const whole = Math.floor(back);
					const newer = at(channel, whole);
					const older = at(channel, whole + 1);
					out[name] = newer + (older - newer) * (back - whole);
				}
			}
			return out;
		},
		reset() {
			for (const channel of record) channel.fill(0);
			head = 0;
			count = 0;
			sinceSample = 0;
			for (const name of CHANNELS) {
				now[name] = 0;
				before[name] = 0;
			}
		},
	};
}
