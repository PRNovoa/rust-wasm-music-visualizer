import type * as Three from 'three';
import { BED_RADIUS, FIELD_RADIUS, random } from '../garden/layout.ts';
import { leanAt } from './field.ts';
import { groundAt, inWater } from './terrain.ts';

/**
 * Wild flowers in the meadow. They grow in patches of one kind, as they do in a real
 * field, and lean in the wind by the same rule as the grass. Like the grass they make
 * no sound of their own. All counts, sizes and colours here are Designed.
 *
 * A flower is a thin stem and a head of five petals round a middle of its own colour. The petals
 * rise outward like a shallow cup, and every head tips its own way, so some show their
 * face and some their side. All flowers share one mesh.
 */

const PATCHES = 44;
const FLOWERS_PER_PATCH = 32;
const FLOWERS = PATCHES * FLOWERS_PER_PATCH;
const PETALS = 5;
/** Three corners for the stem, one for the middle of the head and two for the end of each petal. */
const VERTICES_PER_FLOWER = 4 + PETALS * 2;
const NUMBERS_PER_FLOWER = VERTICES_PER_FLOWER * 3;
/** One triangle for the stem and one for each petal. */
const INDICES_PER_FLOWER = 3 + PETALS * 3;
/** Half the angle a petal covers. A fifth of a turn each would leave no gaps between them. */
const PETAL_HALF_ANGLE = 0.5;
/** Colour of the petals and of the middle: poppy, cornflower, buttercup, daisy, foxglove, campion. */
const KINDS: readonly (readonly [string, string])[] = [
	['#e03a26', '#3a1512'], ['#4f6fe0', '#232a6e'], ['#f5c518', '#d07a12'],
	['#fbf7ea', '#f0c020'], ['#b656d0', '#55246a'], ['#f285ad', '#f7e08a'],
];
const STEM = '#4d6a30';

export interface Flowers {
	mesh: Three.Mesh;
	/** Lean every flower by the wind that has reached it; see the field's `blow`. */
	blow(gusts: ArrayLike<number>, windRadians: number, seconds: number, still: boolean): void;
	/** Draw only this share of the flowers, 0..1. */
	thin(share: number): void;
	/** Brightness of the flowers: 1 is as designed. */
	light(brightness: number): void;
}

/** Corners, colours and triangles of every flower at rest, and where each one grows. */
function plant(THREE: typeof Three, seed: number) {
	const next = random(seed);
	const between = (min: number, max: number) => min + (max - min) * next();
	const positions = new Float32Array(FLOWERS * NUMBERS_PER_FLOWER);
	const colours = new Float32Array(FLOWERS * NUMBERS_PER_FLOWER);
	const indices: number[] = [];
	/** For each flower: x, z, and a phase so no two waver together. */
	const places = new Float32Array(FLOWERS * 3);
	const stem = new THREE.Color(STEM);
	const petal = new THREE.Color();
	const pale = new THREE.Color();
	// A flower's number decides its patch by the remainder, so patches are mixed through
	// the list and drawing only the first part of it thins every patch alike.
	const patches = Array.from({ length: PATCHES }, () => {
		const angle = between(0, Math.PI * 2);
		const radius = between(BED_RADIUS + 1.6, FIELD_RADIUS - 2);
		return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, kind: KINDS[Math.floor(next() * KINDS.length)]! };
	});
	for (let flower = 0; flower < FLOWERS; flower++) {
		const patch = patches[flower % PATCHES]!;
		// Two random numbers added together put more flowers in the middle of the patch.
		let x = patch.x + (between(-1, 1) + between(-1, 1)) * 1.4;
		let z = patch.z + (between(-1, 1) + between(-1, 1)) * 1.4;
		// Never in the bed: a flower that would land there is moved out to its edge.
		const radius = Math.hypot(x, z);
		const least = BED_RADIUS + 0.4;
		if (radius < least) { x *= least / radius; z *= least / radius; }
		// Nor in the pond: one that would land there grows on the far side of its patch instead.
		if (inWater(x, z)) { x = 2 * patch.x - x; z = 2 * patch.z - z; }
		places.set([x, z, between(0, Math.PI * 2)], flower * 3);
		const ground = groundAt(x, z);
		const top = ground + between(0.55, 1.15);
		const size = between(0.06, 0.095);
		const facing = between(0, Math.PI * 2);
		// The side the head tips toward, and by how much.
		const tipsToward = between(0, Math.PI * 2);
		const tip = between(0.15, 0.5);
		const headX = x + between(-0.1, 0.1);
		const headZ = z + between(-0.1, 0.1);
		// The foot of the stem, its top, and the middle of the head in the same place.
		const corners = [x - 0.012, ground, z, x + 0.012, ground, z, headX, top, headZ, headX, top, headZ];
		for (let part = 0; part < PETALS; part++) {
			const middle = facing + (part / PETALS) * Math.PI * 2;
			for (const angle of [middle - PETAL_HALF_ANGLE, middle + PETAL_HALF_ANGLE]) {
				// Out from the middle and a little up, and lower on the side the head tips toward.
				const height = top + size * (0.65 - tip * Math.cos(angle - tipsToward));
				corners.push(headX + Math.cos(angle) * size, height, headZ + Math.sin(angle) * size);
			}
		}
		positions.set(corners, flower * NUMBERS_PER_FLOWER);
		petal.set(patch.kind[0]);
		pale.copy(petal).lerp(new THREE.Color('#ffffff'), 0.18);
		const middle = new THREE.Color(patch.kind[1]);
		for (let corner = 0; corner < VERTICES_PER_FLOWER; corner++) {
			// A green stem, the middle of its kind, and petals with one edge paler than the other.
			const colour = corner < 3 ? stem : corner === 3 ? middle : corner % 2 === 0 ? petal : pale;
			colours.set([colour.r, colour.g, colour.b], flower * NUMBERS_PER_FLOWER + corner * 3);
		}
		const first = flower * VERTICES_PER_FLOWER;
		indices.push(first, first + 1, first + 2);
		for (let part = 0; part < PETALS; part++) indices.push(first + 3, first + 4 + part * 2, first + 5 + part * 2);
	}
	return { positions, colours, indices, places };
}

export function createFlowers(THREE: typeof Three, seed: number): Flowers {
	const { positions, colours, indices, places } = plant(THREE, seed);
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(positions, 3);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	const rest = positions.slice();
	// Not lit, for the same reason as the grass: thin shapes lit by their faces flicker.
	const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = 'Flowers';
	mesh.frustumCulled = false;
	let drawn = FLOWERS;

	return {
		mesh,
		blow(gusts, windRadians, seconds, still) {
			const windX = Math.cos(windRadians);
			const windZ = Math.sin(windRadians);
			for (let flower = 0; flower < drawn; flower++) {
				const first = flower * NUMBERS_PER_FLOWER;
				const lean = still ? 0 : leanAt(
					gusts, windX, windZ, places[flower * 3]!, places[flower * 3 + 1]!, places[flower * 3 + 2]!, seconds,
				);
				// The third corner is the top of the stem, the first is on the ground.
				const reach = lean * (rest[first + 7]! - rest[first + 1]!);
				// The foot of the stem stays; its top and the whole head move together.
				for (let at = first + 6; at < first + NUMBERS_PER_FLOWER; at += 3) {
					positions[at] = rest[at]! + windX * reach;
					positions[at + 2] = rest[at + 2]! + windZ * reach;
				}
			}
			position.needsUpdate = true;
		},
		thin(share) {
			drawn = Math.round(FLOWERS * Math.min(1, Math.max(0, share)));
			geometry.setDrawRange(0, drawn * INDICES_PER_FLOWER);
			mesh.visible = drawn > 0;
		},
		light(brightness) {
			material.color.setScalar(brightness);
		},
	};
}
