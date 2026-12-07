import type * as Three from 'three';
import { paint, ridge, SLATE, STONE, STONE_DARK, TIMBER, WINDOW } from './build.ts';

/** The castle is modelled large and shrunk to this share, so that it fits the view from the garden. */
export const CASTLE_SCALE = 0.8;
/** Tip of the spire and top of the keep's mast in the castle's own measure, before it is shrunk: x, height, z. */
export const SPIRE_TOP: readonly [number, number, number] = [1.5, 8, -0.9];
export const KEEP_TOP: readonly [number, number, number] = [0, 6.9, 0.2];

type Parts = Three.BufferGeometry[];

/** Walls, corner towers, a gatehouse, a hall, a keep and a tall spire, around 0, 0 with their feet below 0. */
export function castle(THREE: typeof Three, next: () => number): Parts {
	const parts: Parts = [];
	/** How far the stonework goes into the hill, so that no foot shows on the slope. */
	const BURIED = 1.2;
	// No two pieces are quite the same stone.
	const stone = () => new THREE.Color(STONE).lerp(new THREE.Color(STONE_DARK), next() * 0.7);
	/** A round tower. With a `roof` it ends in a cone of that height, without one in battlements. */
	const tower = (x: number, z: number, radius: number, height: number, roof: number) => {
		const put = (shape: Three.BufferGeometry, y: number, colour: Three.ColorRepresentation) => {
			parts.push(paint(THREE, shape.translate(x, y, z), colour));
		};
		put(new THREE.CylinderGeometry(radius, radius * 1.12, height + BURIED, 16), (height - BURIED) / 2, stone());
		// The top steps outward on a ring of stone, as real towers do.
		put(new THREE.CylinderGeometry(radius * 1.2, radius, 0.3, 16), height - 0.15, STONE_DARK);
		put(new THREE.CylinderGeometry(radius * 1.2, radius * 1.2, 0.25, 16), height + 0.125, stone());
		if (roof > 0) {
			put(new THREE.ConeGeometry(radius * 1.32, roof, 16), height + 0.25 + roof / 2, SLATE);
			put(new THREE.SphereGeometry(0.08, 8, 6), height + 0.25 + roof, '#d8b24a');
		}
		for (let around = 0; around < 8; around++) {
			const angle = (around / 8) * Math.PI * 2;
			// Battlements round an open top, and narrow windows lower down on every other side.
			if (roof === 0) put(new THREE.BoxGeometry(0.3, 0.4, 0.22).translate(0, 0, radius * 1.09).rotateY(angle), height + 0.45, STONE_DARK);
			if (around % 2 === 0) put(new THREE.BoxGeometry(0.12, 0.5, 0.06).translate(0, 0, radius * 1.02).rotateY(angle + 0.4), height * 0.68, WINDOW);
		}
	};
	const HALF = 3.2;
	for (let side = 0; side < 4; side++) {
		// Each wall is built along x at the far side, then turned to its own side.
		const turn = (side * Math.PI) / 2;
		parts.push(paint(THREE, new THREE.BoxGeometry(HALF * 2, 2.4 + BURIED, 0.5).translate(0, (2.4 - BURIED) / 2, HALF).rotateY(turn), stone()));
		// A walk along the top, wider than the wall, and the teeth that stand on it.
		parts.push(paint(THREE, new THREE.BoxGeometry(HALF * 2, 0.14, 0.7).translate(0, 2.4, HALF).rotateY(turn), STONE_DARK));
		for (let along = -2.6; along <= 2.6; along += 0.65) {
			parts.push(paint(THREE, new THREE.BoxGeometry(0.36, 0.38, 0.2).translate(along, 2.66, HALF + 0.24).rotateY(turn), STONE_DARK));
		}
	}
	for (const [x, z] of [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]] as const) tower(x, z, 0.8, 3.4, 1.7);
	// The gatehouse faces the garden: two small towers with the gate between them.
	tower(-0.85, HALF + 0.15, 0.45, 3, 1.1);
	tower(0.85, HALF + 0.15, 0.45, 3, 1.1);
	parts.push(paint(THREE, new THREE.BoxGeometry(1.1, 1.5, 0.6).translate(0, 0.75, HALF + 0.1), WINDOW));
	parts.push(paint(THREE, new THREE.BoxGeometry(0.8, 1.2, 0.66).translate(0, 0.6, HALF + 0.1), TIMBER));
	// Inside the walls: a hall with a ridged roof, the round keep with its mast, and the spire.
	parts.push(paint(THREE, new THREE.BoxGeometry(2.6, 3.2, 1.5).translate(-1.4, 1.4, -1.5), stone()));
	parts.push(paint(THREE, ridge(THREE, 2.9, 1.8, 1.1).translate(-1.4, 3, -1.5), SLATE));
	tower(KEEP_TOP[0], KEEP_TOP[2], 1.35, KEEP_TOP[1] - 1.5, 0);
	parts.push(paint(THREE, new THREE.CylinderGeometry(0.03, 0.04, 1.3, 6).translate(KEEP_TOP[0], KEEP_TOP[1] - 0.65, KEEP_TOP[2]), TIMBER));
	tower(SPIRE_TOP[0], SPIRE_TOP[2], 0.6, SPIRE_TOP[1] - 2.25, 2);
	return parts.map((part) => part.scale(CASTLE_SCALE, CASTLE_SCALE, CASTLE_SCALE));
}
