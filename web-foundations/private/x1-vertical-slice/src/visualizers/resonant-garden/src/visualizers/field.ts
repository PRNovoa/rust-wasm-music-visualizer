import type * as Three from 'three';
import { BED_RADIUS, FIELD_RADIUS, random } from '../garden/layout.ts';
import { strengthAt } from '../garden/wind.ts';
import { groundAt, inWater, PLOT_HALF, PLOTS } from './terrain.ts';

/**
 * The grass around the bed, and the wheat in its plots. They make no sound of their
 * own: they only show the wind, so a gust can be seen crossing the field and rolling
 * on toward the hills. Wheat is planted close and stands straight, so a gust shows in
 * it as a wave.
 *
 * Every blade is three triangles: two corners on the ground, two halfway up and one
 * tip. All blades share one mesh, so the whole field is one draw call. Wind moves the
 * middle a little and the tip more, which bends the blade instead of tilting it.
 * All sizes, counts and colours here are Designed.
 */

const TUFTS = 4400;
/** Every third tuft is wheat, so that drawing only part of the list thins grass and wheat alike. */
const WHEAT_EVERY = 3;
const BLADES_PER_TUFT = 3;
/** Ground left, ground right, middle left, middle right, tip. */
const VERTICES_PER_BLADE = 5;
const NUMBERS_PER_BLADE = VERTICES_PER_BLADE * 3;
/** Three triangles a blade, listed by corner. */
const INDICES_PER_TUFT = BLADES_PER_TUFT * 9;
/** How high the middle corners are, and how much of the tip's movement they share. */
const MIDDLE = 0.55;
const MIDDLE_SHARE = 0.4;
/** How far a tip moves in full wind, as a share of the blade's height. */
export const MAX_FIELD_LEAN = 0.55;
/** In wind the lean wavers by this share, so the field shimmers instead of tilting as one. */
const FLUTTER = 0.25;
const FLUTTER_HZ = 1.3;

/**
 * How far the tip of a plant at x, z leans, as a share of its height. `windX` and
 * `windZ` are the direction the wind blows toward, `phase` is the plant's own, so that
 * no two waver together. The flowers lean by the same rule as the grass.
 */
export function leanAt(
	gusts: ArrayLike<number>, windX: number, windZ: number, x: number, z: number, phase: number, seconds: number,
): number {
	// Same measure as distanceAlongWind, with the direction worked out once by the caller.
	const strength = strengthAt(gusts, Math.max(0, x * windX + z * windZ + BED_RADIUS));
	return strength * MAX_FIELD_LEAN * (1 + FLUTTER * Math.sin(seconds * FLUTTER_HZ * Math.PI * 2 + phase));
}

export interface Field {
	mesh: Three.Mesh;
	/**
	 * Lean every blade by the wind that has reached it. `gusts` is the gust profile,
	 * `windRadians` where the wind blows toward, `seconds` a running clock for the
	 * shimmer. `still` puts every blade back at rest.
	 */
	blow(gusts: ArrayLike<number>, windRadians: number, seconds: number, still: boolean): void;
	/** Draw only this share of the tufts, 0..1. They were planted in random order, so it thins evenly. */
	thin(share: number): void;
	/** Brightness of the grass: 1 is as designed. */
	light(brightness: number): void;
}

/** The numbers that describe the field as it grows: corners, their colours, the triangles, and each tuft's place. */
interface Planting {
	positions: Float32Array;
	colours: Float32Array;
	indices: number[];
	/** For each tuft: x, z, and a phase so no two shimmer together. */
	places: Float32Array;
}

/** Scatter the tufts round the bed and build every blade at rest. */
function plant(THREE: typeof Three, seed: number): Planting {
	const next = random(seed);
	const between = (min: number, max: number) => min + (max - min) * next();
	const blades = TUFTS * BLADES_PER_TUFT;
	const positions = new Float32Array(blades * NUMBERS_PER_BLADE);
	const colours = new Float32Array(blades * NUMBERS_PER_BLADE);
	const indices: number[] = [];
	const places = new Float32Array(TUFTS * 3);
	const root = new THREE.Color('#44572a');
	const green = new THREE.Color('#7f9846');
	const straw = new THREE.Color('#bfa965');
	const gold = new THREE.Color('#e3c460');
	const ripe = new THREE.Color('#c9a343');
	const stalk = new THREE.Color('#8a7a3a');
	const tip = new THREE.Color();
	const middle = new THREE.Color();

	for (let tuft = 0; tuft < TUFTS; tuft++) {
		const wheat = tuft % WHEAT_EVERY === WHEAT_EVERY - 1;
		let x: number;
		let z: number;
		if (wheat) {
			// Anywhere in its plot: so far along the plot and so far across it.
			const [plotX, plotZ, turn] = PLOTS[Math.floor(tuft / WHEAT_EVERY) % PLOTS.length]!;
			const along = between(-PLOT_HALF[0], PLOT_HALF[0]);
			const across = between(-PLOT_HALF[1], PLOT_HALF[1]);
			x = plotX + along * Math.cos(turn) - across * Math.sin(turn);
			z = plotZ + along * Math.sin(turn) + across * Math.cos(turn);
		} else {
			do {
				const angle = between(0, Math.PI * 2);
				// The power puts more tufts close to the bed, where they are seen, than far away.
				const radius = BED_RADIUS + 0.5 + (FIELD_RADIUS - BED_RADIUS - 0.5) * next() ** 1.35;
				x = Math.cos(angle) * radius;
				z = Math.sin(angle) * radius;
			} while (inWater(x, z));
		}
		places.set([x, z, between(0, Math.PI * 2)], tuft * 3);
		// Some tufts of grass are green, some dry; wheat is gold, riper in places.
		if (wheat) tip.lerpColors(gold, ripe, next());
		else tip.lerpColors(green, straw, next());
		const foot = wheat ? stalk : root;
		middle.lerpColors(foot, tip, MIDDLE);
		const spread = wheat ? 0.14 : 0.2;
		const droop = wheat ? 0.08 : 0.25;
		for (let blade = 0; blade < BLADES_PER_TUFT; blade++) {
			const first = (tuft * BLADES_PER_TUFT + blade) * VERTICES_PER_BLADE;
			const facing = between(0, Math.PI * 2);
			const height = wheat ? between(0.85, 1.15) : between(0.45, 1.1);
			const halfWidth = between(0.025, 0.05);
			const baseX = x + between(-spread, spread);
			const baseZ = z + between(-spread, spread);
			const acrossX = Math.cos(facing) * halfWidth;
			const acrossZ = Math.sin(facing) * halfWidth;
			// The tip hangs to one side, and the middle follows part of the way: a curve at rest.
			const hangX = between(-droop, droop) * height;
			const hangZ = between(-droop, droop) * height;
			const midX = baseX + hangX * MIDDLE_SHARE;
			const midZ = baseZ + hangZ * MIDDLE_SHARE;
			// The land rolls: the blade stands on the ground where it grows.
			const ground = groundAt(baseX, baseZ);
			const midY = ground + height * MIDDLE;
			positions.set([
				baseX - acrossX, ground, baseZ - acrossZ,
				baseX + acrossX, ground, baseZ + acrossZ,
				midX - acrossX * 0.7, midY, midZ - acrossZ * 0.7,
				midX + acrossX * 0.7, midY, midZ + acrossZ * 0.7,
				baseX + hangX, ground + height, baseZ + hangZ,
			], first * 3);
			colours.set([
				foot.r, foot.g, foot.b, foot.r, foot.g, foot.b,
				middle.r, middle.g, middle.b, middle.r, middle.g, middle.b,
				tip.r, tip.g, tip.b,
			], first * 3);
			indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4);
		}
	}
	return { positions, colours, indices, places };
}

export function createField(THREE: typeof Three, seed: number): Field {
	const { positions, colours, indices, places } = plant(THREE, seed);
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(positions, 3);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	geometry.setDrawRange(0, TUFTS * INDICES_PER_TUFT);
	/** Where every corner is in calm air. */
	const rest = positions.slice();
	// Not lit: a thin blade lit by its real faces flickers between bright and black as the
	// camera turns. Its colours are its own, and the garden dims them with the sky.
	const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = 'Field';
	// Tips move every frame, so bounds computed once would go stale; the field is all around anyway.
	mesh.frustumCulled = false;
	let drawn = TUFTS;

	return {
		mesh,
		blow(gusts, windRadians, seconds, still) {
			const windX = Math.cos(windRadians);
			const windZ = Math.sin(windRadians);
			for (let tuft = 0; tuft < drawn; tuft++) {
				const lean = still ? 0 : leanAt(
					gusts, windX, windZ, places[tuft * 3]!, places[tuft * 3 + 1]!, places[tuft * 3 + 2]!, seconds,
				);
				for (let blade = 0; blade < BLADES_PER_TUFT; blade++) {
					const first = (tuft * BLADES_PER_TUFT + blade) * NUMBERS_PER_BLADE;
					// The tip is the fifth corner and the first is on the ground: the difference is the blade's height.
					const reach = lean * (rest[first + 13]! - rest[first + 1]!);
					// Corners 2 and 3 are the middle, corner 4 the tip. The ground corners stay.
					for (let corner = 2; corner < VERTICES_PER_BLADE; corner++) {
						const at = first + corner * 3;
						const share = corner === 4 ? 1 : MIDDLE_SHARE;
						positions[at] = rest[at]! + windX * reach * share;
						positions[at + 2] = rest[at + 2]! + windZ * reach * share;
					}
				}
			}
			position.needsUpdate = true;
		},
		thin(share) {
			drawn = Math.round(TUFTS * Math.min(1, Math.max(0, share)));
			geometry.setDrawRange(0, drawn * INDICES_PER_TUFT);
			mesh.visible = drawn > 0;
		},
		light(brightness) {
			// A material's colour multiplies its vertex colours, so a grey dims every blade.
			material.color.setScalar(brightness);
		},
	};
}
