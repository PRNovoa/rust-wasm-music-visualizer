import type * as Three from 'three';
import { BED_RADIUS, GROUND_Y, random } from '../garden/layout.ts';
import { distanceAlongWind, strengthAt } from '../garden/wind.ts';
import { CASTLE, groundAt } from './terrain.ts';

/**
 * What lives in the country: birds over it, butterflies on the flowers and smoke from
 * the chimneys. Like the sails and the pennants, none of it listens to a band. The wind
 * moves it: birds fly and beat their wings as fast as it blows where they are,
 * butterflies leave their flowers when it comes and settle when it drops, and smoke
 * bends the way it goes. In silence everything holds still.
 * All counts, sizes and speeds here are Designed.
 */

/** A bird or a butterfly is four corners: head, tail and the two wing tips. */
const CORNERS = 4;
const NUMBERS = CORNERS * 3;
/** Two triangles, one for each wing. */
const INDICES = 6;
/** How far behind the middle of the body the wing tips are, as a share of its length. */
const SWEEP = 0.45;

export interface Flock {
	/** The middle of the circle the flock flies round, its size and its height above the bed. */
	x: number;
	z: number;
	radius: number;
	height: number;
	birds: number;
	/** Units a second in full wind; negative flies the other way round. */
	speed: number;
}

/**
 * One flock round the meadow, one round the castle's spire and one far out over the country.
 * All fly higher than any tree, and none passes close over where the camera stands.
 */
export const FLOCKS: readonly Flock[] = [
	{ x: 2, z: 3, radius: 17, height: 8.2, birds: 9, speed: 5 },
	{ x: CASTLE[0], z: CASTLE[1], radius: 6.5, height: 10.8, birds: 7, speed: -4 },
	{ x: 8, z: 10, radius: 21, height: 8.5, birds: 8, speed: 6 },
];
const BIRDS = FLOCKS.reduce((sum, flock) => sum + flock.birds, 0);
/** Wing beats a second in full wind, and the share of full wind at which a bird beats as hard as it can. */
const BEATS = 2.2;
const BEATS_FULLY_AT = 0.25;

const BUTTERFLIES = 26;
/** They live between the bed and this far out, where the camera can see them. */
const BUTTERFLY_REACH = 10;
/** At this share of full wind a butterfly is fully in the air. */
const RISES_AT = 0.2;
/** How far it wanders from its flower sideways, and how high above it: least and most. */
const WANDER = 0.7;
const HOVER_LOW = 0.3;
const HOVER_HIGH = 0.7;
/** Wings at rest: this far up from level, in radians, so that they almost touch. */
const FOLDED = 1.25;
const BUTTERFLY_COLOURS = ['#f7f3e6', '#f3d23b', '#ee8a2b', '#6f9df0', '#f7f3e6'];

/** Puffs of smoke over each chimney. */
export const PUFFS = 6;
/** How far apart the puffs are, and the size of the lowest and how much each one grows, for a chimney of size 1. */
const PUFF_RISE = 0.4;
const PUFF_RADIUS = 0.13;
const PUFF_GROWTH = 0.05;
/** How far a puff one unit up is carried downwind in full wind. Higher puffs go further, by this power. */
const SMOKE_LEAN = 0.5;
const SMOKE_CURVE = 1.3;
/** No puff sits quite over the one below: each is this far off to one side, at most, for a chimney of size 1. */
const PUFF_OFFSET = 0.05;
/** Size of the sideways wobble in wind, and how fast it runs up the smoke. */
const SMOKE_WOBBLE = 0.12;
const SMOKE_WOBBLE_SPEED = 3;

/** The top of a chimney, and the size of the house it belongs to. */
export interface Chimney {
	x: number;
	y: number;
	z: number;
	size: number;
}

export interface Life {
	group: Three.Group;
	/**
	 * Move everything for the wind where it is. `seconds` is a running clock and
	 * `deltaSeconds` the time since the last call; `still` puts everything at rest.
	 */
	stir(gusts: ArrayLike<number>, windRadians: number, seconds: number, deltaSeconds: number, still: boolean): void;
	/** Draw only this share of the birds, butterflies and smoke, 0..1. */
	thin(share: number): void;
	/** Brightness of everything here: 1 is as designed. */
	light(brightness: number): void;
}

/**
 * Write the four corners of one winged thing. `headingX` and `headingZ` say where it
 * looks, `reach` is how far a wing tip is from the body sideways and `lift` how far above it.
 */
function pose(
	positions: Float32Array, at: number, x: number, y: number, z: number,
	headingX: number, headingZ: number, length: number, reach: number, lift: number,
): void {
	const half = length / 2;
	// The wing tips trail behind the body, as a swallow's do.
	const rootX = x - headingX * length * SWEEP;
	const rootZ = z - headingZ * length * SWEEP;
	positions.set([
		x + headingX * half, y, z + headingZ * half,
		x - headingX * half, y, z - headingZ * half,
		rootX - headingZ * reach, y + lift, rootZ + headingX * reach,
		rootX + headingZ * reach, y + lift, rootZ - headingX * reach,
	], at);
}

/** One mesh for a number of winged things, each of one colour. */
function createWinged(THREE: typeof Three, name: string, colours: readonly Three.Color[]) {
	const positions = new Float32Array(colours.length * NUMBERS);
	const tints = new Float32Array(positions.length);
	const indices: number[] = [];
	colours.forEach((colour, one) => {
		for (let corner = 0; corner < CORNERS; corner++) tints.set([colour.r, colour.g, colour.b], (one * CORNERS + corner) * 3);
		const first = one * CORNERS;
		indices.push(first, first + 2, first + 1, first, first + 1, first + 3);
	});
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(positions, 3);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', new THREE.BufferAttribute(tints, 3));
	geometry.setIndex(indices);
	// Not lit: a wing is too thin to shade, and it is seen from above and below.
	const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = name;
	// They move every frame and are all around.
	mesh.frustumCulled = false;
	return { mesh, material, geometry, positions, position };
}

/**
 * Smoke over every chimney, as one mesh. Every puff is the same small shape, larger and
 * paler the higher it is. `bend` leans it downwind by the strength of the wind at its
 * chimney; `draw` shows the smoke of only the first so many chimneys.
 */
function createSmoke(THREE: typeof Three, chimneys: readonly Chimney[], between: (min: number, max: number) => number) {
	const ball = new THREE.IcosahedronGeometry(1, 1);
	const corners = ball.getAttribute('position');
	const perPuff = corners.count;
	const smokePositions = new Float32Array(chimneys.length * PUFFS * perPuff * 3);
	const smokeColours = new Float32Array(smokePositions.length);
	/** Every corner of every puff, measured from the middle of its puff. */
	const shape = new Float32Array(smokePositions.length);
	/** How far each puff is off to the side of its chimney: x and z. */
	const aside = new Float32Array(chimneys.length * PUFFS * 2);
	const colour = new THREE.Color();
	const dark = new THREE.Color('#8f8c86');
	const pale = new THREE.Color('#e4e2da');
	chimneys.forEach((chimney, c) => {
		for (let puff = 0; puff < PUFFS; puff++) {
			const radius = (PUFF_RADIUS + PUFF_GROWTH * puff) * chimney.size * between(0.8, 1.2);
			aside.set([between(-1, 1) * PUFF_OFFSET * chimney.size, between(-1, 1) * PUFF_OFFSET * chimney.size], (c * PUFFS + puff) * 2);
			colour.lerpColors(dark, pale, puff / (PUFFS - 1));
			for (let corner = 0; corner < perPuff; corner++) {
				const at = ((c * PUFFS + puff) * perPuff + corner) * 3;
				shape.set([corners.getX(corner) * radius, corners.getY(corner) * radius * 0.8, corners.getZ(corner) * radius], at);
				// Lighter on top, as if lit from above.
				const shade = 0.88 + 0.12 * corners.getY(corner);
				smokeColours.set([colour.r * shade, colour.g * shade, colour.b * shade], at);
			}
		}
	});
	ball.dispose();
	const smokeGeometry = new THREE.BufferGeometry();
	const smokePosition = new THREE.BufferAttribute(smokePositions, 3);
	smokeGeometry.setAttribute('position', smokePosition);
	smokeGeometry.setAttribute('color', new THREE.BufferAttribute(smokeColours, 3));
	// See-through, and thinner the more of it overlaps; it writes no depth, so a puff never hides the one behind it.
	const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false });
	const mesh = new THREE.Mesh(smokeGeometry, material);
	mesh.name = 'Smoke';
	mesh.frustumCulled = false;
	return {
		mesh,
		material,
		bend(strengthOver: (x: number, z: number) => number, windX: number, windZ: number, seconds: number) {
			chimneys.forEach((chimney, c) => {
				const strength = strengthOver(chimney.x, chimney.z);
				for (let puff = 0; puff < PUFFS; puff++) {
					const rise = (puff + 0.6) * PUFF_RISE * chimney.size;
					const lean = strength * SMOKE_LEAN * rise ** SMOKE_CURVE;
					// The wobble runs up the smoke, grows with height and needs wind.
					const wobble = Math.sin(puff * 1.1 - seconds * SMOKE_WOBBLE_SPEED + c) * SMOKE_WOBBLE * strength * (puff / PUFFS);
					const x = chimney.x + aside[(c * PUFFS + puff) * 2]! + windX * lean - windZ * wobble;
					const y = chimney.y + rise;
					const z = chimney.z + aside[(c * PUFFS + puff) * 2 + 1]! + windZ * lean + windX * wobble;
					const first = (c * PUFFS + puff) * perPuff * 3;
					for (let at = first; at < first + perPuff * 3; at += 3) {
						smokePositions[at] = shape[at]! + x;
						smokePositions[at + 1] = shape[at + 1]! + y;
						smokePositions[at + 2] = shape[at + 2]! + z;
					}
				}
			});
			smokePosition.needsUpdate = true;
		},
		draw(count: number) {
			smokeGeometry.setDrawRange(0, count * PUFFS * perPuff);
		},
	};
}

/**
 * The flocks, as one mesh. Each bird has a place in its flock: behind the leader, to one
 * side and a little up or down. `fly` carries every flock round its circle and beats its
 * wings, both by the strength of the wind where the flock is.
 */
function createBirds(THREE: typeof Three, between: (min: number, max: number) => number) {
	const feather = new THREE.Color('#2f3138');
	const birds = createWinged(THREE, 'Birds', Array.from({ length: BIRDS }, () => feather.clone().offsetHSL(0, 0, between(-0.03, 0.03))));
	const formation = new Float32Array(BIRDS * 4);
	let bird = 0;
	for (const flock of FLOCKS) {
		for (let member = 0; member < flock.birds; member++, bird++) {
			// A loose V: rows of two behind the leader, each row wider than the one before.
			const row = Math.ceil(member / 2);
			const side = member % 2 === 0 ? -1 : 1;
			formation.set([row * 0.75 + between(-0.2, 0.2), side * row * 0.45 + between(-0.15, 0.15), between(-0.3, 0.3), between(0.8, 1.05)], bird * 4);
		}
	}
	/** How far round its circle each flock is, in radians, and where its wing beat is. */
	const round = FLOCKS.map(() => between(0, Math.PI * 2));
	const beat = FLOCKS.map(() => 0);
	return {
		...birds,
		fly(strengthOver: (x: number, z: number) => number, delta: number) {
		let one = 0;
		FLOCKS.forEach((flock, f) => {
			const strength = strengthOver(flock.x, flock.z);
			round[f]! += (strength * flock.speed * delta) / flock.radius;
			beat[f]! += strength * BEATS * Math.PI * 2 * delta;
			const effort = Math.min(1, strength / BEATS_FULLY_AT);
			const way = Math.sign(flock.speed);
			for (let member = 0; member < flock.birds; member++, one++) {
				const [back, aside, up, size] = [formation[one * 4]!, formation[one * 4 + 1]!, formation[one * 4 + 2]!, formation[one * 4 + 3]!];
				const radius = flock.radius + aside;
				// Behind the leader means less far round the circle.
				const angle = round[f]! - (way * back) / flock.radius;
				const x = flock.x + Math.cos(angle) * radius;
				const z = flock.z + Math.sin(angle) * radius;
				const flap = Math.sin(beat[f]! + member * 0.9) * 0.4 * size * effort;
				pose(birds.positions, one * NUMBERS, x, GROUND_Y + flock.height + up, z, -Math.sin(angle) * way, Math.cos(angle) * way, 0.34 * size, 0.62 * size, flap);
			}
		});
		birds.position.needsUpdate = true;
		},
	};
}

/**
 * The butterflies, as one mesh. `flutter` lifts each off its flower when the wind reaches
 * it, lets it wander near by, and sets it down again when the wind drops.
 */
function createButterflies(THREE: typeof Three, next: () => number, between: (min: number, max: number) => number) {
	/** The flower each sits on: x, height, z, then which way it faces and three phases of its own. */
	const homes = new Float32Array(BUTTERFLIES * 7);
	const sizes = new Float32Array(BUTTERFLIES);
	const colour = new THREE.Color();
	const butterflies = createWinged(THREE, 'Butterflies', Array.from({ length: BUTTERFLIES }, (_, one) => {
		const angle = between(0, Math.PI * 2);
		const radius = between(BED_RADIUS + 0.8, BUTTERFLY_REACH);
		const x = Math.cos(angle) * radius;
		const z = Math.sin(angle) * radius;
		homes.set([x, groundAt(x, z) + between(0.7, 1.1), z, between(0, 6.3), between(0, 6.3), between(0, 6.3), between(0, 6.3)], one * 7);
		sizes[one] = between(0.11, 0.16);
		return colour.set(BUTTERFLY_COLOURS[Math.floor(next() * BUTTERFLY_COLOURS.length)]!).clone();
	}));
	/** How far along its wandering each butterfly is. It only grows in wind. */
	const wandered = new Float32Array(BUTTERFLIES);
	return {
		...butterflies,
		flutter(strengthOver: (x: number, z: number) => number, delta: number) {
		for (let one = 0; one < BUTTERFLIES; one++) {
			const [homeX, homeY, homeZ, facing, a, b, c] = [
				homes[one * 7]!, homes[one * 7 + 1]!, homes[one * 7 + 2]!, homes[one * 7 + 3]!, homes[one * 7 + 4]!, homes[one * 7 + 5]!, homes[one * 7 + 6]!,
			];
			const strength = strengthOver(homeX, homeZ);
			wandered[one]! += strength * delta * (1.6 + (one % 5) * 0.25);
			const far = wandered[one]!;
			/** 0 on its flower, 1 fully in the air. */
			const flying = Math.min(1, strength / RISES_AT);
			const x = homeX + flying * Math.sin(far + a) * WANDER;
			const y = homeY + flying * (HOVER_LOW + (HOVER_HIGH - HOVER_LOW) * (0.5 + 0.5 * Math.sin(far * 1.7 + b)));
			const z = homeZ + flying * Math.sin(far * 1.3 + c) * WANDER;
			const heading = facing + far * 0.9;
			// Folded on the flower; in the air the wings open and beat.
			const fold = FOLDED + flying * (0.25 + 0.85 * Math.sin(far * 14 + a) - FOLDED);
			const wing = sizes[one]!;
			pose(butterflies.positions, one * NUMBERS, x, y, z, Math.cos(heading), Math.sin(heading), wing * 0.8, wing * Math.cos(fold), wing * Math.sin(fold));
		}
		butterflies.position.needsUpdate = true;
		},
	};
}

export function createLife(THREE: typeof Three, seed: number, chimneys: readonly Chimney[]): Life {
	const next = random(seed);
	const between = (min: number, max: number) => min + (max - min) * next();

	const birds = createBirds(THREE, between);
	const butterflies = createButterflies(THREE, next, between);
	const smoke = createSmoke(THREE, chimneys, between);

	const group = new THREE.Group();
	group.name = 'Life';
	group.add(birds.mesh, butterflies.mesh, smoke.mesh);
	let share = 1;

	const life: Life = {
		group,
		stir(gusts, windRadians, seconds, deltaSeconds, still) {
			// Nothing of it is drawn at the lowest quality step, so nothing needs moving.
			if (share === 0) return;
			const delta = Math.max(0, deltaSeconds);
			const windX = Math.cos(windRadians);
			const windZ = Math.sin(windRadians);
			const strengthOver = (x: number, z: number) => (still ? 0 : strengthAt(gusts, distanceAlongWind(x, z, windRadians)));

			birds.fly(strengthOver, delta);
			butterflies.flutter(strengthOver, delta);
			smoke.bend(strengthOver, windX, windZ, seconds);
		},
		thin(part) {
			share = Math.min(1, Math.max(0, part));
			const some = (count: number) => Math.round(count * share);
			birds.geometry.setDrawRange(0, some(BIRDS) * INDICES);
			butterflies.geometry.setDrawRange(0, some(BUTTERFLIES) * INDICES);
			smoke.draw(some(chimneys.length));
			for (const mesh of [birds.mesh, butterflies.mesh, smoke.mesh]) mesh.visible = share > 0;
		},
		light(brightness) {
			for (const material of [birds.material, butterflies.material, smoke.material]) material.color.setScalar(brightness);
		},
	};
	life.thin(1);
	life.stir([], 0, 0, 0, true);
	return life;
}
