import type * as Three from 'three';
import { GROUND_RADIUS, random } from '../garden/layout.ts';
import { distanceAlongWind, strengthAt } from '../garden/wind.ts';
import { HAZE, SKY_RADIUS } from './backdrop.ts';
import { faceted, lumpy, merge, paint, PLASTER, TILE, TIMBER, WINDOW } from './build.ts';
import { castle, CASTLE_SCALE, KEEP_TOP, SPIRE_TOP } from './castle.ts';
import type { Chimney } from './life.ts';
import { createPennants, type PennantPlace } from './pennants.ts';
import { barn, chapel, cottage, fence, haystack, mushrooms, pond, ruin, sheep, wall, well } from './props.ts';
import { CASTLE, groundAt, PLOT_HALF, PLOTS, POND, RUIN, WATER_Y, WINDMILL } from './terrain.ts';

/**
 * The world the garden stands in: a castle on its hill, a windmill, a village round its
 * chapel, hamlets, a farm, a ruined tower, a pond, a ring of standing stones, groves,
 * bushes and rocks, with mountains and a moon behind them. It is scenery: none of it
 * listens to a band. Only the windmill's sails and the pennants move, and only with
 * the wind. All shapes, places and colours are Designed.
 *
 * Everything that stands still is built from many simple shapes, painted and merged
 * into one mesh, so the whole world costs one draw call.
 */

/** Trees, bushes, rocks and mushrooms, before those that would stand on something built are left out. */
const WILD_THINGS = 320;
/** The middle of each grove. Most trees stand in one of these, the rest alone. */
const GROVES: readonly (readonly [number, number])[] = [
	[-17, -34], [8, -36], [27, -21], [34, -4], [29, 10], [22, 23], [-7, 33], [-22, 25], [-31, 10], [-30, -8], [-25, -21],
];
const GROVE_RADIUS = 5;
/** The camera never comes near trees further out than this, so they are built from fewer triangles. */
const FINE_WITHIN = 24;
/** Cottages: x, z, the way each faces and its size. */
const COTTAGES: readonly (readonly [number, number, number, number])[] = [
	// The hamlet below the castle.
	[-13.5, -24, 0.4, 1], [-11.5, -27, 1.9, 0.85], [3.5, -24.5, 2.6, 1.1], [5.5, -27.5, 0.9, 0.9], [-16.5, -27.5, 1.1, 0.9], [1.5, -28, 2.2, 0.85], [7.5, -23.5, 0.3, 0.95],
	// The farm by the mill.
	[-15.5, -10, 1.2, 0.9], [-14.5, -14.5, 2.9, 0.75],
	// The village round the chapel.
	[17, -8.5, 0.5, 1], [19.5, -2.6, 2.4, 0.9], [22.3, -2.2, 0.9, 1.05], [24.6, -6, 1.9, 0.9], [25, -10.5, 2.8, 1], [20.6, -12.6, 0.2, 0.85],
	// A hamlet on the way to the ruin, and the farmhouse by the barn.
	[-12, 19, 0.7, 1], [-15.2, 16.4, 2.1, 0.85], [-9.4, 22.2, 2.9, 0.9], [-18.8, 7.6, 1.7, 0.95],
];
const CHAPEL: readonly [number, number, number] = [21.5, -7, 0.3];
const BARN: readonly [number, number, number] = [-22, 4.5, 1.2];
const WELLS: readonly (readonly [number, number])[] = [[20, -5.4], [-12.4, 16.4]];
/** The sheepfold: its middle and how far the fence is from it. */
const FOLD: readonly [number, number, number] = [-16.5, 11.5, 3];
/** Haystacks: by the barn and beside the wheat. */
const HAYSTACKS: readonly (readonly [number, number])[] = [
	[-18.5, 2.6], [-17.3, 1.4], [-19.6, 1.2], [7.6, -13], [8.5, -14.8], [-1, 13], [0, 14.6], [15.2, 3.8],
];
/** Sheep outside the fold: on the slope below the castle and on the way to the ruin. */
const GRAZING: readonly (readonly [number, number])[] = [
	[-1, -19], [0.2, -20.5], [-2.4, -21], [1.5, -18.2], [-0.6, -22.3], [1, 19], [2.6, 20.4], [-0.4, 21], [3.3, 18.3],
];
/** What is left of a low wall round the bed: where each stretch starts and ends, in degrees round the middle. */
const WALLS: readonly (readonly [number, number])[] = [[20, 50], [110, 155], [200, 245], [290, 335]];
const WALL_RADIUS = 4.8;
/** Radians a second the sails turn in full wind. */
const SAIL_SPEED = 2.4;
/** The sails face this way round the vertical: toward where the page first looks from. */
const SAIL_FACING = 0.64;
/** Where the garden's own two banners stand, behind the bed. */
const BANNERS: readonly (readonly [number, number])[] = [[-5, -1], [2.7, -4.9]];
const BANNER_HEIGHT = 3.3;
const STONE_RING: readonly [number, number] = [-4.1, -9.8];

type Parts = Three.BufferGeometry[];

export interface Scenery {
	group: Three.Group;
	/** The top of every cottage's chimney. */
	chimneys: readonly Chimney[];
	/** Turn the sails and shape the pennants for the wind. `still` leaves both at rest. */
	blow(gusts: ArrayLike<number>, windRadians: number, seconds: number, deltaSeconds: number, still: boolean): void;
	/** Draw only this share of the smaller and the wild things, 0..1. What is built always stays. */
	thin(share: number): void;
	/** Brightness of the mountains and the moon, which no light reaches: 1 is as designed. */
	light(brightness: number): void;
}

/** The windmill without its sails: a tapering tower with a gallery, a door, windows and a domed cap. */
function millTower(THREE: typeof Three): Parts {
	const front = (shape: Three.BufferGeometry, turn: number) => shape.rotateY(SAIL_FACING + turn);
	return [
		paint(THREE, new THREE.CylinderGeometry(0.75, 1.25, 4, 16).translate(0, 1.6, 0), PLASTER),
		paint(THREE, new THREE.CylinderGeometry(1.38, 1.3, 0.1, 16).translate(0, 1.35, 0), TIMBER),
		// Half a ball, drawn out upward.
		paint(THREE, new THREE.SphereGeometry(0.86, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.2, 1).translate(0, 3.6, 0), TILE),
		paint(THREE, front(new THREE.BoxGeometry(0.42, 0.85, 0.1).translate(0, 0.42, 1.2), 0.9), TIMBER),
		paint(THREE, front(new THREE.BoxGeometry(0.22, 0.3, 0.1).translate(0, 2.1, 0.99), 0.9), WINDOW),
		paint(THREE, front(new THREE.BoxGeometry(0.22, 0.3, 0.1).translate(0, 2.6, 0.92), -1.1), WINDOW),
	];
}

/** Four sails round a hub, built facing +z with the hub on 0, 0, 0. Each is a frame of laths with cloth on it. */
function sails(THREE: typeof Three): Three.BufferGeometry {
	const parts: Parts = [paint(THREE, new THREE.CylinderGeometry(0.16, 0.16, 0.5, 10).rotateX(Math.PI / 2), TIMBER)];
	for (let sail = 0; sail < 4; sail++) {
		const turn = (sail * Math.PI) / 2;
		const lath = (width: number, height: number, x: number, y: number) => {
			parts.push(paint(THREE, new THREE.BoxGeometry(width, height, 0.05).translate(x, y, 0.2).rotateZ(turn), TIMBER));
		};
		lath(0.08, 2.7, 0, 1.35);
		lath(0.04, 1.95, 0.58, 1.65);
		for (let bar = 0; bar < 5; bar++) lath(0.58, 0.04, 0.29, 0.7 + bar * 0.47);
		parts.push(paint(THREE, new THREE.BoxGeometry(0.52, 1.9, 0.02).translate(0.31, 1.65, 0.19).rotateZ(turn), '#efe6cf'));
	}
	return merge(THREE, parts);
}

/**
 * A tree standing on 0, 0: a pine, or a round-headed tree, sometimes in blossom.
 * A tree that is not `fine` has the same shape with a quarter of the triangles.
 */
function tree(THREE: typeof Three, kind: number, size: number, shade: number, fine: boolean): Parts {
	const trunk = (height: number, radius: number) => (
		paint(THREE, new THREE.CylinderGeometry(radius * 0.5, radius, height, fine ? 8 : 5).translate(0, height / 2 - 0.2, 0), TIMBER)
	);
	const parts: Parts = [];
	if (kind < 0.3) {
		parts.push(trunk(1.3, 0.16));
		const low = new THREE.Color('#1f4731');
		const high = new THREE.Color('#3f7648').lerp(new THREE.Color('#5c8f50'), shade);
		// Five skirts of branches, each smaller, higher and lighter than the one below.
		for (let tier = 0; tier < 5; tier++) {
			const skirt = new THREE.ConeGeometry(0.95 - tier * 0.16, 1.05, fine ? 12 : 7);
			parts.push(paint(THREE, skirt.translate(0, 1 + tier * 0.52, 0), low.clone().lerp(high, tier / 4)));
		}
	} else {
		parts.push(trunk(2.1, 0.2));
		const dark = kind > 0.86 ? new THREE.Color('#d48fb8') : new THREE.Color('#2f5f31').lerp(new THREE.Color('#5c8a3c'), shade);
		const light = kind > 0.86 ? new THREE.Color('#f6dbe8') : dark.clone().lerp(new THREE.Color('#a9c463'), 0.55);
		// A crown of four uneven balls: x, height, z and size of each. The higher, the lighter.
		const balls = [[0, 2.3, 0, 1], [0.65, 1.95, 0.25, 0.68], [-0.55, 2.05, -0.35, 0.62], [0.1, 2.95, -0.1, 0.58]] as const;
		balls.forEach(([x, y, z, radius], ball) => {
			const round = lumpy(new THREE.IcosahedronGeometry(radius, fine ? 2 : 1), 0.22, shade * 9 + ball);
			parts.push(paint(THREE, round.scale(1, 0.85, 1).translate(x, y, z), dark.clone().lerp(light, (y - 1.9) / 1.1)));
		});
	}
	return parts.map((part) => part.scale(size, size, size));
}

/** A bush: two uneven balls, low and wide. */
function bush(THREE: typeof Three, size: number, shade: number): Parts {
	const colour = new THREE.Color('#355f33').lerp(new THREE.Color('#6a9146'), shade);
	return [[0, 0.35, 0, 1], [0.6, 0.25, 0.2, 0.7]].map(([x, y, z, radius], ball) => {
		const round = lumpy(new THREE.IcosahedronGeometry(radius! * size, 2), 0.25, shade * 7 + ball);
		return paint(THREE, round.scale(1, 0.7, 1).translate(x! * size, y! * size, z! * size), ball === 0 ? colour : colour.clone().multiplyScalar(0.85));
	});
}

/** Trees, bushes, rocks and mushrooms over the land, clear of the bed and of what is built. */
function wilds(THREE: typeof Three, next: () => number, add: (parts: Parts, x: number, z: number, turn?: number) => void): void {
	const between = (min: number, max: number) => min + (max - min) * next();
	/** Places taken: x, z and the room each needs. */
	const built: (readonly [number, number, number])[] = [
		[...CASTLE, 8.5], [...WINDMILL, 3.5], [...STONE_RING, 3.6], [...RUIN, 3.6], [...POND, 4.2],
		[CHAPEL[0], CHAPEL[1], 3.4], [BARN[0], BARN[1], 3.4], [FOLD[0], FOLD[1], FOLD[2] + 0.8],
		...BANNERS.map(([x, z]) => [x, z, 1] as const),
		...COTTAGES.map(([x, z, , size]) => [x, z, 1.9 * size] as const),
		...PLOTS.map(([x, z]) => [x, z, Math.hypot(...PLOT_HALF) + 0.2] as const),
	];
	// Kinds take turns, so drawing only the first part of the list thins every kind alike.
	for (let thing = 0; thing < WILD_THINGS; thing++) {
		const kind = thing % 8;
		let x: number;
		let z: number;
		if (kind >= 1 && kind <= 3) {
			// A tree in a grove. The square root spreads them evenly over the grove's circle.
			const grove = GROVES[Math.floor(thing / 8) % GROVES.length]!;
			const angle = between(0, Math.PI * 2);
			const away = GROVE_RADIUS * Math.sqrt(next());
			x = grove[0] + Math.cos(angle) * away;
			z = grove[1] + Math.sin(angle) * away;
		} else {
			// Trees keep clear of where the camera can go; only low things grow close to the bed.
			const [from, to] = kind === 0 ? [15, 37] : kind < 6 ? [GROUND_RADIUS + 0.9, 18] : kind === 6 ? [GROUND_RADIUS + 0.6, 30] : [GROUND_RADIUS + 0.7, 9];
			const angle = between(0, Math.PI * 2);
			const radius = between(from, to);
			x = Math.cos(angle) * radius;
			z = Math.sin(angle) * radius;
		}
		let parts: Parts;
		if (kind < 4) parts = tree(THREE, next(), between(0.75, 1.5), next(), Math.hypot(x, z) < FINE_WITHIN);
		else if (kind < 6) parts = bush(THREE, between(0.3, 0.65), next());
		else if (kind === 6) {
			const size = between(0.2, 0.6);
			parts = [paint(THREE, lumpy(new THREE.IcosahedronGeometry(size, 1), 0.3, next() * 9).scale(1, 0.6, 0.8).translate(0, size * 0.2, 0), '#8f8f86')];
		} else parts = mushrooms(THREE, next);
		// Made before the place is judged, so that leaving one out does not move the rest.
		if (built.some(([bx, bz, room]) => Math.hypot(x - bx, z - bz) < room)) parts.forEach((part) => part.dispose());
		else add(parts, x, z, between(0, Math.PI * 2));
	}
}

/**
 * Everything that stands still, as one geometry. `steps` counts its corners after what
 * is built, then after each smaller thing people have put there, then after each wild
 * thing, so that fewer of those can be drawn. `chimneys` is where smoke should rise.
 */
function landmarks(THREE: typeof Three, next: () => number): { geometry: Three.BufferGeometry; steps: number[]; chimneys: Chimney[] } {
	const all: Parts = [];
	let corners = 0;
	const keep = (part: Three.BufferGeometry) => {
		all.push(part);
		// Merging lists three corners for every triangle.
		corners += part.index ? part.index.count : part.getAttribute('position').count;
	};
	/** Turn shapes that stand on 0, 0 and put them on the land at x, z. */
	const add = (parts: Parts, x: number, z: number, turn = 0) => {
		for (const part of parts) keep(part.rotateY(turn).translate(x, groundAt(x, z), z));
	};
	add(castle(THREE, next), ...CASTLE);
	add(millTower(THREE), ...WINDMILL);
	const chimneys = COTTAGES.map(([x, z, turn, size], house) => {
		add(cottage(THREE, size, house % 2 === 1), x, z, turn);
		// The chimney stands at 0.5, 0.2 in the cottage's own measure and ends 1.95 up; turned as the cottage is.
		const [alongX, alongZ] = [0.5 * size, 0.2 * size];
		return {
			x: x + alongX * Math.cos(turn) + alongZ * Math.sin(turn), y: groundAt(x, z) + 1.95 * size,
			z: z - alongX * Math.sin(turn) + alongZ * Math.cos(turn), size,
		};
	});
	add(chapel(THREE), CHAPEL[0], CHAPEL[1], CHAPEL[2]);
	add(barn(THREE), BARN[0], BARN[1], BARN[2]);
	add(ruin(THREE, next), ...RUIN);
	for (const [x, z] of WELLS) add(well(THREE), x, z, next() * 3);
	// The water lies level whatever the land does, so it is placed by its own height.
	for (const part of pond(THREE, 3.4, next)) keep(part.translate(POND[0], WATER_Y, POND[1]));
	// Seven standing stones in a ring, each a little different and none quite upright.
	for (let stone = 0; stone < 7; stone++) {
		const angle = (stone / 7) * Math.PI * 2;
		const height = 1.5 + next() * 1.2;
		const block = lumpy(new THREE.CylinderGeometry(0.26, 0.4, height + 0.6, 7, 3), 0.18, stone);
		const leaning = faceted(block.scale(1, 1, 0.6).translate(0, height / 2 - 0.3, 0).rotateZ((next() - 0.5) * 0.25));
		add([paint(THREE, leaning, '#9c9c92')], STONE_RING[0] + Math.cos(angle) * 2.3, STONE_RING[1] + Math.sin(angle) * 2.3, -angle);
	}
	for (const [x, z] of BANNERS) {
		add([paint(THREE, new THREE.CylinderGeometry(0.035, 0.06, BANNER_HEIGHT + 0.4, 8).translate(0, BANNER_HEIGHT / 2 - 0.2, 0), TIMBER)], x, z);
	}
	const steps = [corners];
	/** One more thing that can be left out on a slow machine. */
	const thing = (parts: Parts, x: number, z: number, turn = 0) => {
		add(parts, x, z, turn);
		steps.push(corners);
	};
	/** Lengths of something built along x, laid end to end from one place to another, each on its own ground. */
	const line = (piece: (index: number) => Parts, length: number, x1: number, z1: number, x2: number, z2: number) => {
		const count = Math.max(1, Math.round(Math.hypot(x2 - x1, z2 - z1) / length));
		// Turning a shape about the vertical takes its x toward -z, hence the sign.
		const turn = Math.atan2(z1 - z2, x2 - x1);
		for (let index = 0; index < count; index++) {
			const share = (index + 0.5) / count;
			thing(piece(index), x1 + (x2 - x1) * share, z1 + (z2 - z1) * share, turn);
		}
	};
	HAYSTACKS.forEach(([x, z], stack) => thing(haystack(THREE, 0.8 + next() * 0.4, stack + next()), x, z));
	// The fold is fenced all the way round and holds five sheep.
	const FOLD_SIDES = 19;
	for (let side = 0; side < FOLD_SIDES; side++) {
		const [from, to] = [(side / FOLD_SIDES) * Math.PI * 2, ((side + 1) / FOLD_SIDES) * Math.PI * 2];
		line(() => fence(THREE), 1, FOLD[0] + Math.cos(from) * FOLD[2], FOLD[1] + Math.sin(from) * FOLD[2], FOLD[0] + Math.cos(to) * FOLD[2], FOLD[1] + Math.sin(to) * FOLD[2]);
	}
	const flock: (readonly [number, number])[] = [
		...Array.from({ length: 5 }, () => [FOLD[0] + (next() - 0.5) * 3.4, FOLD[1] + (next() - 0.5) * 3.4] as const), ...GRAZING,
	];
	flock.forEach(([x, z], one) => thing(sheep(THREE, 0.9 + next() * 0.35, one % 3 !== 0, one), x, z, next() * Math.PI * 2));
	// A fence along the side of each plot of wheat that faces the garden.
	for (const [x, z, turn] of PLOTS) {
		const toward = Math.sign(-(x * -Math.sin(turn) + z * Math.cos(turn))) || 1;
		const [edgeX, edgeZ] = [x - Math.sin(turn) * (PLOT_HALF[1] + 0.5) * toward, z + Math.cos(turn) * (PLOT_HALF[1] + 0.5) * toward];
		const [runX, runZ] = [Math.cos(turn) * PLOT_HALF[0], Math.sin(turn) * PLOT_HALF[0]];
		line(() => fence(THREE), 1, edgeX - runX, edgeZ - runZ, edgeX + runX, edgeZ + runZ);
	}
	for (const [from, to] of WALLS) {
		const [start, end] = [(from * Math.PI) / 180, (to * Math.PI) / 180];
		line(
			(index) => wall(THREE, from + index * 1.7), 1.25,
			Math.cos(start) * WALL_RADIUS, Math.sin(start) * WALL_RADIUS, Math.cos(end) * WALL_RADIUS, Math.sin(end) * WALL_RADIUS,
		);
	}
	wilds(THREE, next, thing);
	return { geometry: merge(THREE, all), steps, chimneys };
}

/** A ring of sharp peaks, pale with distance, with snow on the highest. Drawn without fog, already hazed. */
function createMountains(THREE: typeof Three, next: () => number): Three.Mesh {
	const STEPS = 180;
	const RADIUS = SKY_RADIUS - 9;
	const foot = new THREE.Color(HAZE);
	const rock = new THREE.Color('#8fa3ba');
	const snow = new THREE.Color('#f5f8fc');
	const top = new THREE.Color();
	// Whole numbers of ridges fit round the circle, so the end meets the start.
	const ridges = [3, 5, 8, 13, 21].map((count) => ({ count, phase: next() * Math.PI * 2, weight: 1 / Math.sqrt(count) }));
	const total = ridges.reduce((sum, ridge) => sum + ridge.weight, 0);
	const positions: number[] = [];
	const colours: number[] = [];
	const indices: number[] = [];
	for (let step = 0; step < STEPS; step++) {
		const angle = (step / STEPS) * Math.PI * 2;
		let level = 0;
		// 1 - |sin| has sharp tops and round valleys: the opposite of a rolling hill.
		for (const ridge of ridges) level += ridge.weight * (1 - Math.abs(Math.sin((angle * ridge.count) / 2 + ridge.phase)));
		const height = 5 + 15 * (level / total) ** 1.6;
		const x = Math.cos(angle) * RADIUS;
		const z = Math.sin(angle) * RADIUS;
		const ground = groundAt(x, z);
		// Foot, a line of bare rock most of the way up, and the peak.
		positions.push(x, ground, z, x, ground + height * 0.6, z, x, ground + height, z);
		top.lerpColors(rock, snow, THREE.MathUtils.smoothstep(height, 9, 15));
		colours.push(foot.r, foot.g, foot.b, rock.r, rock.g, rock.b, top.r, top.g, top.b);
		const here = step * 3;
		const there = ((step + 1) % STEPS) * 3;
		indices.push(here, here + 1, there, there, here + 1, there + 1, here + 1, here + 2, there + 1, there + 1, here + 2, there + 2);
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	const mountains = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
	mountains.name = 'Mountains';
	return mountains;
}

/** A large pale moon, low in the day sky beside the castle. */
function createMoon(THREE: typeof Three): Three.Mesh {
	const direction = new THREE.Vector3(-0.02, 0.3, -1).normalize();
	const disc = new THREE.CircleGeometry(3, 40);
	disc.lookAt(direction);
	// See-through, as the moon is by day; it writes no depth so the sky behind it is untouched.
	const moon = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({
		color: '#f3f7fb', transparent: true, opacity: 0.6, depthWrite: false, fog: false, side: THREE.DoubleSide,
	}));
	moon.name = 'Moon';
	moon.position.copy(direction).multiplyScalar(SKY_RADIUS - 2);
	return moon;
}

export function createScenery(THREE: typeof Three, seed: number): Scenery {
	const next = random(seed);
	const mountains = createMountains(THREE, next);
	const moon = createMoon(THREE);
	const material = new THREE.MeshLambertMaterial({ vertexColors: true });
	const { geometry, steps, chimneys } = landmarks(THREE, next);
	const world = new THREE.Mesh(geometry, material);
	world.name = 'Landmarks';

	const wheel = new THREE.Mesh(sails(THREE), material);
	wheel.name = 'Sails';
	// The hub sits high on the tower, in front of it on the side the sails face.
	wheel.position.set(
		WINDMILL[0] + Math.sin(SAIL_FACING) * 1.1, groundAt(...WINDMILL) + 3.2, WINDMILL[1] + Math.cos(SAIL_FACING) * 1.1,
	);
	wheel.rotation.y = SAIL_FACING;

	const castleTop = groundAt(...CASTLE);
	const flags: PennantPlace[] = [
		...[SPIRE_TOP, KEEP_TOP].map(([x, height, z], tower) => ({
			x: CASTLE[0] + x * CASTLE_SCALE, y: castleTop + height * CASTLE_SCALE, z: CASTLE[1] + z * CASTLE_SCALE,
			length: 1.6, colour: tower === 0 ? '#c8322c' : '#e3b93c',
		})),
		...BANNERS.map(([x, z], banner) => ({
			x, y: groundAt(x, z) + BANNER_HEIGHT, z, length: 1.3, colour: banner === 0 ? '#c8322c' : '#3c5fc0',
		})),
	];
	const pennants = createPennants(THREE, flags);
	const group = new THREE.Group();
	group.name = 'Scenery';
	group.add(mountains, moon, world, wheel, pennants.mesh);
	const far = [mountains.material, moon.material] as Three.MeshBasicMaterial[];
	const moonColour = far[1]!.color.clone();

	return {
		group,
		chimneys,
		blow(gusts, windRadians, seconds, deltaSeconds, still) {
			pennants.wave(gusts, windRadians, seconds, still);
			if (still) return;
			// No wind, no turning: like everything else here, the mill rests in silence.
			const strength = strengthAt(gusts, distanceAlongWind(WINDMILL[0], WINDMILL[1], windRadians));
			wheel.rotation.z -= strength * SAIL_SPEED * Math.max(0, deltaSeconds);
		},
		thin(share) {
			// `steps` has one entry more than there are things to leave out: the first is what is built.
			const kept = Math.round((steps.length - 1) * Math.min(1, Math.max(0, share)));
			geometry.setDrawRange(0, steps[kept]!);
		},
		light(brightness) {
			far[0]!.color.setScalar(brightness);
			far[1]!.color.copy(moonColour).multiplyScalar(brightness);
		},
	};
}
