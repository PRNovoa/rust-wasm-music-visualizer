import type { Kernel } from '../kernel.ts';
import { createWindHistory, distanceAlongWind, WIND_REACH, WIND_SPEED } from './wind.ts';

/** The register of the music a stem listens to. */
export type Band = 'bass' | 'mid' | 'high';

/** Normalized readings from the host, each in 0..1; silence is all zeros. */
export interface Features {
	rms: number;
	bass: number;
	mid: number;
	high: number;
}

export interface Stem {
	band: Band;
	/** How fast the stem swings back, in Hz. Lower means a longer tail. */
	frequencyHz: number;
	/** Where the stem stands. A stem without a place feels the wind the moment it enters. */
	x?: number;
	z?: number;
}

/** How many points of the field the gust profile describes. */
export const GUST_SAMPLES = 32;
/** Seconds the gust profile takes to follow the level, so the field does not flicker. Designed. */
const GUST_TAU_SECONDS = 0.2;

export interface Simulation {
	/** Current bend of each stem, in the order the stems were given. Reused every frame. */
	readonly bends: Float32Array;
	/**
	 * Strength of the wind in 0..1 along its own direction: the first value is at the upwind
	 * edge of the bed, the last one `WIND_REACH` further downwind. Reused every frame.
	 */
	readonly gusts: Float32Array;
	/**
	 * Advance every stem by `deltaSeconds` and return `bends`. `windRadians` is the
	 * direction the wind blows toward; a gust reaches each stem after travelling to it.
	 */
	step(features: Features, deltaSeconds: number, dampingRatio: number, windRadians?: number): Float32Array;
	/** Forget all motion and the wind in transit: used on seek, reset, a new track and a return from a hidden tab. */
	reset(): void;
}

/**
 * Holds the spring state of the garden. The Rust kernel is stateless, so position
 * and velocity live here and are passed in on every call.
 */
export function createSimulation(kernel: Kernel, stems: readonly Stem[]): Simulation {
	const bends = new Float32Array(stems.length);
	const velocities = new Float32Array(stems.length);
	const gusts = new Float32Array(GUST_SAMPLES);
	const wind = createWindHistory();
	/** The sound as it was when the gust now arriving somewhere entered the garden. Reused. */
	const arriving: Features = { rms: 0, bass: 0, mid: 0, high: 0 };

	return {
		bends,
		gusts,
		step(features, deltaSeconds, dampingRatio, windRadians = 0) {
			wind.push(features, deltaSeconds);
			for (let index = 0; index < stems.length; index++) {
				const stem = stems[index]!;
				const position = bends[index]!;
				const velocity = velocities[index]!;
				// The gust reaching this stem now entered the garden this long ago.
				const delay = stem.x === undefined || stem.z === undefined
					? 0
					: distanceAlongWind(stem.x, stem.z, windRadians) / WIND_SPEED;
				const target = kernel.bend_target(wind.sample(delay, arriving)[stem.band]);
				// Both calls read the previous state, so compute both before storing either.
				const nextPosition = kernel.spring_position(
					position, velocity, target, deltaSeconds, stem.frequencyHz, dampingRatio,
				);
				velocities[index] = kernel.spring_velocity(
					position, velocity, target, deltaSeconds, stem.frequencyHz, dampingRatio,
				);
				bends[index] = nextPosition;
			}
			// The same travelling wind, sampled evenly along its path for whatever draws it.
			for (let sample = 0; sample < GUST_SAMPLES; sample++) {
				const delay = (sample / (GUST_SAMPLES - 1)) * WIND_REACH / WIND_SPEED;
				const strength = kernel.bend_target(wind.sample(delay, arriving).rms);
				gusts[sample] = kernel.smooth(gusts[sample]!, strength, deltaSeconds, GUST_TAU_SECONDS);
			}
			return bends;
		},
		reset() {
			bends.fill(0);
			velocities.fill(0);
			gusts.fill(0);
			wind.reset();
		},
	};
}
