import type { Band, Stem } from './simulation.ts';

/** A stem with a place in the bed. Lengths are in scene units. */
export interface PlantedStem extends Stem {
	x: number;
	z: number;
	height: number;
	/** 0..1, a per-stem colour variation so the bed does not look stamped. */
	tint: number;
	/** Which way the plant faces, in radians around the vertical. */
	turn: number;
}

export interface Species {
	/** Centre frequency of the sway in Hz; each stem varies by up to 10%. */
	frequencyHz: number;
	/** Nearest and farthest z of the band this species is planted in. */
	depth: readonly [number, number];
	/** Shortest and tallest stem. */
	height: readonly [number, number];
}

/** Stems are planted inside this radius; the ground disc is larger. */
export const BED_RADIUS = 3.1;
/** The field around the bed reaches this far from the centre. Designed. */
export const FIELD_RADIUS = 22;
/** Height of the ground in the scene, and the radius of the bed's own patch of it. */
export const GROUND_Y = -1.15;
export const GROUND_RADIUS = 4.2;

/**
 * All values Designed. The camera looks from +z, so reeds stand at the back and
 * the short stalks in front, where they overlap the plants behind them. Lower
 * frequency means a slower sway and a longer tail after the sound stops.
 */
export const SPECIES: Readonly<Record<Band, Species>> = {
	bass: { frequencyHz: 0.8, depth: [-2.4, -1.05], height: [1.75, 2.2] },
	mid: { frequencyHz: 1.6, depth: [-0.75, 0.5], height: [1.05, 1.4] },
	high: { frequencyHz: 3, depth: [0.8, 1.9], height: [0.55, 0.85] },
};

export const DEFAULT_COUNTS: Readonly<Record<Band, number>> = { bass: 40, mid: 60, high: 60 };

const ORDER: readonly Band[] = ['bass', 'mid', 'high'];

/** Small seeded generator (mulberry32): the same seed gives the same numbers in 0..1. */
export function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Plant the garden. Stems come grouped by species, bass then mid then high, so
 * each species occupies one contiguous range of indices.
 */
export function createLayout(
	seed: number,
	counts: Readonly<Record<Band, number>> = DEFAULT_COUNTS,
): PlantedStem[] {
	const next = random(seed);
	// A second stream for looks only, so a visual detail never moves a stem or retunes it.
	const look = random(seed ^ 0x9e3779b9);
	const between = (min: number, max: number) => min + (max - min) * next();
	const stems: PlantedStem[] = [];
	for (const band of ORDER) {
		const species = SPECIES[band];
		for (let i = 0; i < counts[band]; i++) {
			const z = between(species.depth[0], species.depth[1]);
			// Half-width of the round bed at this depth, so every stem stays inside it.
			const reach = Math.sqrt(BED_RADIUS * BED_RADIUS - z * z);
			stems.push({
				band,
				frequencyHz: species.frequencyHz * between(0.9, 1.1),
				x: between(-reach, reach),
				z,
				height: between(species.height[0], species.height[1]),
				tint: next(),
				turn: look() * Math.PI * 2,
			});
		}
	}
	return stems;
}
