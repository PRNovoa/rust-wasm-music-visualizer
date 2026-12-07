import type * as Three from 'three';
import { BED_RADIUS, GROUND_Y, random } from '../garden/layout.ts';
import { strengthAt, WIND_SPEED } from '../garden/wind.ts';

/**
 * The wind itself, drawn: pale wavy ribbons that ride it across the field. A streak
 * moves at the speed of the wind where it is and is as visible as that wind is
 * strong, so in calm air there is nothing to see and nothing moves.
 *
 * A flat ribbon disappears when seen edge-on, so each streak is two ribbons crossed,
 * one lying flat and one standing up. All counts and sizes here are Designed.
 */

const STREAKS = 40;
/** Along the wind, streaks live from this far upwind of the centre to this far downwind. */
const UPWIND = 10;
const SPAN = 26;
/** To each side of the wind's path through the centre. */
const HALF_WIDTH = 9;
/** Cross-sections along a streak. Each has two vertices in each of the two ribbons. */
const SECTIONS = 17;
const VERTICES_PER_STREAK = SECTIONS * 4;
const OPACITY = 0.55;
const RIBBON_HALF_WIDTH = 0.028;
/** Height of the waves along a streak, and how many fit in its length. */
const WAVE_HEIGHT = 0.09;
const WAVES = 1.2;

export interface Streaks {
	mesh: Three.Mesh;
	/** Advance every streak by `deltaSeconds` of the wind in `gusts`. `still` hides them. */
	flow(gusts: ArrayLike<number>, windRadians: number, deltaSeconds: number, still: boolean): void;
}

export function createStreaks(THREE: typeof Three, seed: number): Streaks {
	const next = random(seed);
	const between = (min: number, max: number) => min + (max - min) * next();
	/** How far each streak has travelled along the span, and its fixed lane, height, length and wave. */
	const along = new Float32Array(STREAKS);
	const lanes = new Float32Array(STREAKS);
	const heights = new Float32Array(STREAKS);
	const lengths = new Float32Array(STREAKS);
	const phases = new Float32Array(STREAKS);
	for (let i = 0; i < STREAKS; i++) {
		along[i] = between(0, SPAN);
		lanes[i] = between(-HALF_WIDTH, HALF_WIDTH);
		heights[i] = GROUND_Y + between(0.4, 3);
		lengths[i] = between(1.6, 3.4);
		phases[i] = between(0, Math.PI * 2);
	}

	const positions = new Float32Array(STREAKS * VERTICES_PER_STREAK * 3);
	// Red, green, blue and opacity for each vertex. Only the opacity changes.
	const colours = new Float32Array(STREAKS * VERTICES_PER_STREAK * 4).fill(1);
	for (let i = 3; i < colours.length; i += 4) colours[i] = 0;
	// Two triangles between each cross-section and the next, for each of the two ribbons.
	const indices: number[] = [];
	for (let i = 0; i < STREAKS; i++) {
		for (let section = 0; section < SECTIONS - 1; section++) {
			for (let ribbon = 0; ribbon < 2; ribbon++) {
				const here = i * VERTICES_PER_STREAK + section * 4 + ribbon * 2;
				const there = here + 4;
				indices.push(here, here + 1, there, there, here + 1, there + 1);
			}
		}
	}
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(positions, 3);
	const colour = new THREE.BufferAttribute(colours, 4);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', colour);
	geometry.setIndex(indices);
	const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
		color: '#fffaf0', vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
	}));
	mesh.name = 'Wind';
	mesh.frustumCulled = false;

	return {
		mesh,
		flow(gusts, windRadians, deltaSeconds, still) {
			mesh.visible = !still;
			if (still) return;
			const windX = Math.cos(windRadians);
			const windZ = Math.sin(windRadians);
			const step = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
			for (let i = 0; i < STREAKS; i++) {
				// The head's place along the wind's path, measured from the centre of the garden.
				const strength = strengthAt(gusts, along[i]! - UPWIND + BED_RADIUS);
				// Carried by the wind: no wind, no movement. Past the end, start again upwind.
				along[i] = (along[i]! + step * WIND_SPEED * strength) % SPAN;
				// Fades in and out at the two ends of the span, so starting again is not a jump.
				const opacity = strength * OPACITY * Math.sin(Math.PI * along[i]! / SPAN);
				for (let section = 0; section < SECTIONS; section++) {
					// 0 at the tail, 1 at the head.
					const share = section / (SECTIONS - 1);
					const s = along[i]! - UPWIND - (1 - share) * lengths[i]!;
					// Widest in the middle, a point at each end.
					const half = RIBBON_HALF_WIDTH * Math.sin(Math.PI * share);
					// The wave is fixed to the streak, so it travels with it and rests when it rests.
					const y = heights[i]! + WAVE_HEIGHT * Math.sin(share * WAVES * Math.PI * 2 + phases[i]!);
					const first = i * VERTICES_PER_STREAK + section * 4;
					for (let vertex = 0; vertex < 4; vertex++) {
						const side = vertex % 2 === 0 ? -half : half;
						// Vertices 0 and 1 belong to the flat ribbon, 2 and 3 to the upright one.
						const lane = lanes[i]! + (vertex < 2 ? side : 0);
						const at = (first + vertex) * 3;
						// Along the wind, then across it: (windZ, -windX) is at right angles to (windX, windZ).
						positions[at] = windX * s + windZ * lane;
						positions[at + 1] = y + (vertex < 2 ? 0 : side);
						positions[at + 2] = windZ * s - windX * lane;
						colours[(first + vertex) * 4 + 3] = opacity;
					}
				}
			}
			position.needsUpdate = true;
			colour.needsUpdate = true;
		},
	};
}
