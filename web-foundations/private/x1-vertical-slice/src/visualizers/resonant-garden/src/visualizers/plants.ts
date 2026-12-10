import type * as Three from 'three';

/**
 * Plant shapes for the garden. Every shape is one unit tall with its base on the
 * origin, so an instance only needs a position, a turn and a height. All sizes,
 * curves and colours here are Designed.
 *
 * A shape is built from swept parts: a profile (a ring of corners for a stem, just
 * two corners for a flat leaf) is carried along a curved centre line and narrowed on
 * the way. Leaves are single sheets, so their material must draw both faces.
 */

/** A point of a centre line: [distance outward from the plant's axis, height]. */
type Point = readonly [number, number];

interface Part {
	/** Centre line as a quadratic Bézier: start, the point that pulls the curve, end. */
	path: readonly [Point, Point, Point];
	/** Direction the part grows outward in, as an angle around the vertical. */
	turn: number;
	/** Half-width at `t`, which runs from 0 at the start of the path to 1 at its end. */
	radius: (t: number) => number;
	/** Corners of the profile: three or more make a tube, two make a flat ribbon. */
	sides: number;
	/** Colours at the start and end of the path. */
	from: string;
	to: string;
}

interface Buffers {
	positions: number[];
	colours: number[];
	indices: number[];
}

/** Rings along a part. More makes smoother curves and more triangles. */
const RINGS = 6;

/** Where the stalk ends and its bud hangs from. */
const STALK_TIP: Point = [0.2, 0.9];
const BUD_END: Point = [0.215, 0.76];
/** Middle of the bud, as x, y, z in the stalk's own space. */
export const BUD_CENTRE: readonly [number, number, number] = [
	(STALK_TIP[0] + BUD_END[0]) / 2, (STALK_TIP[1] + BUD_END[1]) / 2, 0,
];

function sweep(THREE: typeof Three, buffers: Buffers, part: Part): void {
	const [start, pull, end] = part.path;
	const cos = Math.cos(part.turn);
	const sin = Math.sin(part.turn);
	const from = new THREE.Color(part.from);
	const to = new THREE.Color(part.to);
	const colour = new THREE.Color();
	const first = buffers.positions.length / 3;

	for (let ring = 0; ring <= RINGS; ring++) {
		const t = ring / RINGS;
		// Point on the Bézier curve, and the direction the curve is heading in there.
		const a = (1 - t) * (1 - t);
		const b = 2 * (1 - t) * t;
		const c = t * t;
		const out = a * start[0] + b * pull[0] + c * end[0];
		const up = a * start[1] + b * pull[1] + c * end[1];
		const headingOut = (1 - t) * (pull[0] - start[0]) + t * (end[0] - pull[0]);
		const headingUp = (1 - t) * (pull[1] - start[1]) + t * (end[1] - pull[1]);
		const length = Math.hypot(headingOut, headingUp) || 1;
		// At right angles to the heading, still in the plane the part curves in.
		const faceOut = -headingUp / length;
		const faceUp = headingOut / length;

		const radius = part.radius(t);
		colour.lerpColors(from, to, t);
		for (let side = 0; side < part.sides; side++) {
			const angle = (side / part.sides) * Math.PI * 2;
			const across = Math.cos(angle) * radius;
			const through = Math.sin(angle) * radius;
			const outward = out + faceOut * through;
			// Turn the flat [outward, across] pair around the vertical.
			buffers.positions.push(
				outward * cos - across * sin,
				up + faceUp * through,
				outward * sin + across * cos,
			);
			buffers.colours.push(colour.r, colour.g, colour.b);
		}
	}

	// Two triangles for each four-cornered patch between one ring and the next. A tube
	// joins its last corner back to its first; a ribbon has one patch and stays open.
	const patches = part.sides > 2 ? part.sides : part.sides - 1;
	for (let ring = 0; ring < RINGS; ring++) {
		for (let side = 0; side < patches; side++) {
			const next = (side + 1) % part.sides;
			const low = first + ring * part.sides;
			const high = low + part.sides;
			buffers.indices.push(low + side, high + side, low + next);
			buffers.indices.push(low + next, high + side, high + next);
		}
	}
}

function build(THREE: typeof Three, parts: readonly Part[]): Three.BufferGeometry {
	const buffers: Buffers = { positions: [], colours: [], indices: [] };
	for (const part of parts) sweep(THREE, buffers, part);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(buffers.positions, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(buffers.colours, 3));
	geometry.setIndex(buffers.indices);
	geometry.computeVertexNormals();
	return geometry;
}

/** A leaf that rises, arches over and narrows to a point. `length` 1 reaches about 0.93 high. */
function leaf(turn: number, length: number, reach: number, width: number, from: string, to: string): Part {
	return {
		path: [[0, 0], [reach * 0.15, length * 1.2], [reach, length * 0.85]],
		turn,
		// Narrows to a tip that is thin but not a single point, so the last patch keeps a surface to light.
		radius: (t) => width * Math.sqrt(1 - 0.98 * t),
		sides: 2,
		from,
		to,
	};
}

/** Bass: a cattail. A straight stem with a brown head, and three long leaves around it. */
export function reedGeometry(THREE: typeof Three): Three.BufferGeometry {
	return build(THREE, [
		{
			path: [[0, 0], [0, 0.5], [0, 0.99]],
			turn: 0, radius: (t) => 0.013 - 0.009 * t, sides: 4, from: '#1f4a33', to: '#6f9a5a',
		},
		{
			path: [[0, 0.7], [0, 0.8], [0, 0.9]],
			turn: 0, radius: (t) => 0.034 * Math.sin(Math.PI * t) ** 0.35, sides: 5, from: '#4a2f1c', to: '#7a5230',
		},
		leaf(0.4, 0.95, 0.24, 0.024, '#1f4a33', '#5c9a58'),
		leaf(2.5, 0.8, 0.32, 0.022, '#1f4a33', '#5c9a58'),
		leaf(4.4, 0.62, 0.28, 0.02, '#1f4a33', '#5c9a58'),
	]);
}

/** Mids: a tuft of leaves of different lengths fanning out from one point. */
export function grassGeometry(THREE: typeof Three): Three.BufferGeometry {
	const blades: readonly [number, number, number][] = [
		// turn, length, reach
		[0.2, 1.05, 0.2], [1.3, 0.8, 0.42], [2.3, 0.95, 0.3],
		[3.4, 0.7, 0.48], [4.3, 1.0, 0.26], [5.4, 0.6, 0.4],
	];
	return build(THREE, blades.map(([turn, length, reach]) => (
		leaf(turn, length, reach, 0.03, '#2f6b35', '#b5d477')
	)));
}

/** Highs: a thin stem that arches over at the top. Its bud is a separate shape so it can glow. */
export function stalkGeometry(THREE: typeof Three): Three.BufferGeometry {
	return build(THREE, [{
		path: [[0, 0], [0, 1.2], STALK_TIP],
		turn: 0, radius: (t) => 0.016 - 0.009 * t, sides: 4, from: '#6f8552', to: '#d9d6a0',
	}]);
}

/** The bud hanging from the stalk's tip, in the stalk's own space so both share one placement. */
export function budGeometry(THREE: typeof Three): Three.BufferGeometry {
	const middle: Point = [BUD_CENTRE[0], BUD_CENTRE[1]];
	return build(THREE, [{
		path: [STALK_TIP, middle, BUD_END],
		turn: 0, radius: (t) => 0.055 * Math.sin(Math.PI * t) ** 0.7, sides: 6, from: '#f6dc9a', to: '#fff3c4',
	}]);
}
