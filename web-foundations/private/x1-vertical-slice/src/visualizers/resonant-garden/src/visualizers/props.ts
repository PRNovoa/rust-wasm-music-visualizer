import type * as Three from 'three';
import { faceted, lumpy, paint, PLASTER, ridge, SLATE, STONE, STONE_DARK, THATCH, TILE, TIMBER, WINDOW } from './build.ts';

/**
 * Smaller things people have built or keep in the country: cottages, a chapel, a barn,
 * a ruined tower, a well, haystacks, fences, walls and sheep, and the mushrooms that grow by
 * themselves. Each stands on 0, 0 with its feet a little below 0, for when the land
 * slopes, and is returned as painted shapes ready to be merged. All sizes are Designed.
 */

type Parts = Three.BufferGeometry[];

/** A chapel: a nave under a ridged roof with a square tower and a pointed spire at one end. */
export function chapel(THREE: typeof Three): Parts {
	const parts: Parts = [
		paint(THREE, new THREE.BoxGeometry(3, 2.2, 1.7).translate(0.4, 0.7, 0), STONE),
		paint(THREE, ridge(THREE, 3.2, 2, 1.3).translate(0.4, 1.8, 0), SLATE),
		// The tower goes deeper into the ground than the nave: it stands at the low end.
		paint(THREE, new THREE.BoxGeometry(1.3, 4.6, 1.3).translate(-1.6, 1.7, 0), STONE_DARK),
		paint(THREE, new THREE.BoxGeometry(1.5, 0.16, 1.5).translate(-1.6, 4, 0), STONE),
		// A cone with four sides is a pyramid; turned an eighth, its faces line up with the tower's.
		paint(THREE, faceted(new THREE.ConeGeometry(1, 2.4, 4).rotateY(Math.PI / 4)).translate(-1.6, 5.28, 0), SLATE),
		paint(THREE, new THREE.BoxGeometry(0.06, 0.5, 0.06).translate(-1.6, 6.7, 0), '#d8b24a'),
		paint(THREE, new THREE.BoxGeometry(0.06, 0.06, 0.3).translate(-1.6, 6.78, 0), '#d8b24a'),
		paint(THREE, new THREE.BoxGeometry(0.08, 1, 0.5).translate(-2.26, 0.5, 0), TIMBER),
	];
	// Tall narrow windows along both sides of the nave, and openings for the bell near the top of the tower.
	for (const side of [-0.86, 0.86]) {
		for (const along of [-0.3, 0.5, 1.3]) parts.push(paint(THREE, new THREE.BoxGeometry(0.22, 0.8, 0.06).translate(along, 1, side), WINDOW));
	}
	for (let face = 0; face < 4; face++) {
		parts.push(paint(THREE, new THREE.BoxGeometry(0.3, 0.55, 0.06).translate(0, 3.3, 0.66).rotateY((face * Math.PI) / 2).translate(-1.6, 0, 0), WINDOW));
	}
	return parts;
}

/** A timber barn under a deep thatched roof, with a double door on one long side. */
export function barn(THREE: typeof Three): Parts {
	const parts: Parts = [
		paint(THREE, new THREE.BoxGeometry(3.4, 1.9, 2.2).translate(0, 0.55, 0), '#7c5238'),
		paint(THREE, ridge(THREE, 3.9, 2.9, 1.7).translate(0, 1.45, 0), THATCH),
		paint(THREE, new THREE.BoxGeometry(1.3, 1.3, 0.06).translate(0, 0.65, 1.11), WINDOW),
		paint(THREE, new THREE.BoxGeometry(0.2, 0.3, 0.06).translate(0, 1.75, 1.11), WINDOW),
	];
	// Posts at the corners and beside the door, lighter than the boards.
	for (const post of [-1.66, -0.72, 0.72, 1.66]) parts.push(paint(THREE, new THREE.BoxGeometry(0.1, 1.5, 0.05).translate(post, 0.75, 1.12), '#a07a55'));
	return parts;
}

/** What is left of a watchtower: a broken round wall, higher on one side, with fallen stones at its foot. */
export function ruin(THREE: typeof Three, next: () => number): Parts {
	const SIDES = 12;
	const RADIUS = 1.5;
	const parts: Parts = [];
	const stone = () => new THREE.Color(STONE_DARK).lerp(new THREE.Color('#77786f'), next());
	for (let side = 0; side < SIDES; side++) {
		const angle = (side / SIDES) * Math.PI * 2;
		// Tallest at the back, fallen away to almost nothing at the front, and ragged on top.
		const height = 0.9 + 2.3 * (1 + Math.cos(angle - 2.2)) + next() * 0.9;
		const piece = new THREE.BoxGeometry(0.82, height + 1, 0.34).translate(0, (height - 1) / 2, RADIUS).rotateY(angle);
		parts.push(paint(THREE, piece, stone()));
		// A window gap in the tall part.
		if (height > 4.4) parts.push(paint(THREE, new THREE.BoxGeometry(0.2, 0.6, 0.38).translate(0, height * 0.62, RADIUS).rotateY(angle), WINDOW));
	}
	for (let fallen = 0; fallen < 6; fallen++) {
		const angle = next() * Math.PI * 2;
		const away = RADIUS + 0.6 + next() * 1.6;
		const block = lumpy(new THREE.BoxGeometry(0.5, 0.34, 0.4, 2, 2, 2), 0.25, fallen).rotateY(next() * 3).translate(Math.cos(angle) * away, 0.05, Math.sin(angle) * away);
		parts.push(paint(THREE, faceted(block), stone()));
	}
	// Ivy up the tall side.
	for (const [height, size] of [[1.1, 0.5], [2, 0.42], [2.9, 0.34]] as const) {
		parts.push(paint(THREE, lumpy(new THREE.IcosahedronGeometry(size, 1), 0.3, height).scale(1, 1.3, 0.5).translate(0.2, height, RADIUS + 0.2).rotateY(2.5), '#3f6a35'));
	}
	return parts;
}

/** A well: a ring of stone, two posts, a small roof and the bucket hanging under it. */
export function well(THREE: typeof Three): Parts {
	return [
		paint(THREE, new THREE.CylinderGeometry(0.46, 0.5, 0.75, 12).translate(0, 0.2, 0), STONE),
		paint(THREE, new THREE.CylinderGeometry(0.36, 0.36, 0.04, 12).translate(0, 0.56, 0), WINDOW),
		paint(THREE, new THREE.BoxGeometry(0.08, 1.3, 0.08).translate(-0.5, 0.65, 0), TIMBER),
		paint(THREE, new THREE.BoxGeometry(0.08, 1.3, 0.08).translate(0.5, 0.65, 0), TIMBER),
		paint(THREE, ridge(THREE, 1.4, 0.9, 0.45).translate(0, 1.3, 0), THATCH),
		paint(THREE, new THREE.CylinderGeometry(0.03, 0.03, 1, 6).rotateZ(Math.PI / 2).translate(0, 1.1, 0), TIMBER),
		paint(THREE, new THREE.CylinderGeometry(0.11, 0.09, 0.2, 8).translate(0.1, 0.8, 0), '#7c5238'),
	];
}

/** A haystack: a rounded heap of straw round a pole. */
export function haystack(THREE: typeof Three, size: number, phase: number): Parts {
	const heap = lumpy(new THREE.SphereGeometry(0.75, 12, 8), 0.12, phase).scale(1, 1.25, 1).translate(0, 0.55, 0);
	return [
		paint(THREE, heap, new THREE.Color('#c9aa55').offsetHSL(0, 0, (phase % 1) * 0.08 - 0.04)),
		paint(THREE, new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6).translate(0, 1.65, 0), TIMBER),
	].map((part) => part.scale(size, size, size));
}

/** One length of fence along x, a unit long: a post at its start and two rails. */
export function fence(THREE: typeof Three): Parts {
	return [
		paint(THREE, new THREE.BoxGeometry(0.09, 1, 0.09).translate(-0.5, 0.3, 0), TIMBER),
		paint(THREE, new THREE.BoxGeometry(1.08, 0.07, 0.04).translate(0, 0.62, 0), '#7c5f47'),
		paint(THREE, new THREE.BoxGeometry(1.08, 0.07, 0.04).translate(0, 0.32, 0), '#7c5f47'),
	];
}

/** One length of dry-stone wall along x, a little over a unit long, no two alike. */
export function wall(THREE: typeof Three, phase: number): Parts {
	const body = lumpy(new THREE.BoxGeometry(1.25, 0.75, 0.36, 4, 2, 2), 0.16, phase).translate(0, 0.12, 0);
	const cap = lumpy(new THREE.BoxGeometry(0.5, 0.16, 0.3, 2, 1, 2), 0.2, phase + 3).translate(Math.sin(phase) * 0.3, 0.56, 0);
	const grey = new THREE.Color('#9a9a90').offsetHSL(0, 0, Math.sin(phase * 5) * 0.04);
	return [paint(THREE, faceted(body), grey), paint(THREE, faceted(cap), grey.clone().multiplyScalar(0.9))];
}

/** A sheep, standing along x. `grazing` lowers its head to the grass. */
export function sheep(THREE: typeof Three, size: number, grazing: boolean, phase: number): Parts {
	const DARK = '#3b3632';
	const parts: Parts = [
		paint(THREE, lumpy(new THREE.IcosahedronGeometry(0.3, 1), 0.2, phase).scale(1.35, 0.95, 0.9).translate(0, 0.5, 0), '#efe9da'),
		paint(THREE, new THREE.IcosahedronGeometry(0.12, 1).scale(1.3, 1, 0.9).translate(0.45, grazing ? 0.28 : 0.62, 0), DARK),
	];
	for (const [x, z] of [[-0.22, -0.12], [-0.22, 0.12], [0.22, -0.12], [0.22, 0.12]] as const) {
		parts.push(paint(THREE, new THREE.BoxGeometry(0.06, 0.45, 0.06).translate(x, 0.1, z), DARK));
	}
	return parts.map((part) => part.scale(size, size, size));
}

/** A few mushrooms growing together: pale stems under red caps. */
export function mushrooms(THREE: typeof Three, next: () => number): Parts {
	const parts: Parts = [];
	for (let one = 0; one < 4; one++) {
		const size = 0.07 + next() * 0.09;
		const x = (next() - 0.5) * 0.5;
		const z = (next() - 0.5) * 0.5;
		parts.push(paint(THREE, new THREE.CylinderGeometry(size * 0.3, size * 0.4, size * 2.2, 6).translate(x, size * 0.8, z), PLASTER));
		// Half a ball, a little flattened.
		const cap = new THREE.SphereGeometry(size, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1).translate(x, size * 1.8, z);
		parts.push(paint(THREE, cap, one % 3 === 2 ? '#d9a441' : '#c8322c'));
	}
	return parts;
}

/** A pond, as a flat sheet of water with lily pads on it. The land around it is a hollow, so only the middle shows. */
export function pond(THREE: typeof Three, radius: number, next: () => number): Parts {
	const parts: Parts = [paint(THREE, new THREE.CircleGeometry(radius, 28).rotateX(-Math.PI / 2), '#6c9db3')];
	for (let pad = 0; pad < 7; pad++) {
		const angle = next() * Math.PI * 2;
		const away = next() * radius * 0.5;
		// Not a whole circle: a lily pad has a notch.
		const leaf = new THREE.CircleGeometry(0.16 + next() * 0.1, 10, 0, 5.4).rotateX(-Math.PI / 2).rotateY(next() * 6);
		parts.push(paint(THREE, leaf.translate(Math.cos(angle) * away, 0.015, Math.sin(angle) * away), '#4f8a43'));
		if (pad % 3 === 0) {
			parts.push(paint(THREE, new THREE.IcosahedronGeometry(0.06, 0).scale(1, 0.7, 1).translate(Math.cos(angle) * away, 0.06, Math.sin(angle) * away), '#f7e9f0'));
		}
	}
	return parts;
}

/** A timber-framed cottage with a ridged roof, a door and a chimney, standing on 0, 0. */
export function cottage(THREE: typeof Three, size: number, thatched: boolean): Parts {
	const parts: Parts = [
		// The walls go a little into the ground, for when the land slopes.
		paint(THREE, new THREE.BoxGeometry(1.7, 1.5, 1.2).translate(0, 0.35, 0), PLASTER),
		paint(THREE, ridge(THREE, 2, 1.56, 0.9).translate(0, 1.1, 0), thatched ? THATCH : TILE),
		paint(THREE, new THREE.BoxGeometry(0.22, 0.7, 0.22).translate(0.5, 1.6, 0.2), STONE_DARK),
		paint(THREE, new THREE.BoxGeometry(0.32, 0.62, 0.06).translate(-0.3, 0.31, 0.61), TIMBER),
		paint(THREE, new THREE.BoxGeometry(0.28, 0.26, 0.06).translate(0.42, 0.62, 0.61), WINDOW),
	];
	// The frame: posts up both long walls and a rail along each.
	for (const face of [-0.61, 0.61]) {
		for (const post of [-0.82, -0.05, 0.82]) {
			parts.push(paint(THREE, new THREE.BoxGeometry(0.07, 1.1, 0.04).translate(post, 0.55, face), TIMBER));
		}
		parts.push(paint(THREE, new THREE.BoxGeometry(1.7, 0.07, 0.04).translate(0, 1.06, face), TIMBER));
	}
	return parts.map((part) => part.scale(size, size, size));
}
