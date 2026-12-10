import type * as Three from 'three';
import { distanceAlongWind, strengthAt } from '../garden/wind.ts';

/**
 * Pennants: long pointed flags. In calm air they hang down their poles; in wind they
 * stream out the way it blows and ripple, so they show both its direction and its
 * strength where they stand. All sizes here are Designed.
 */

/** Cross-sections along the cloth, each with a corner on either edge. */
const SECTIONS = 7;
const VERTICES_PER_PENNANT = SECTIONS * 2;
/** Half the height of the cloth at the pole, as a share of its length. It narrows to a point. */
const HALF_HOIST = 0.16;
/** At this share of full wind the cloth already streams straight out. */
const STREAMS_AT = 0.45;
/** Size of the ripple as a share of the length, how many fit along the cloth, and how fast they run. */
const RIPPLE = 0.09;
const RIPPLES = 1.3;
const RIPPLE_SPEED = 9;

export interface PennantPlace {
	/** Where the cloth is tied to its pole. */
	x: number;
	y: number;
	z: number;
	length: number;
	colour: string;
}

export interface Pennants {
	mesh: Three.Mesh;
	/** Shape every pennant for the wind where it stands. `seconds` is a running clock; `still` leaves them hanging. */
	wave(gusts: ArrayLike<number>, windRadians: number, seconds: number, still: boolean): void;
}

export function createPennants(THREE: typeof Three, places: readonly PennantPlace[]): Pennants {
	const positions = new Float32Array(places.length * VERTICES_PER_PENNANT * 3);
	const colours = new Float32Array(positions.length);
	const indices: number[] = [];
	const colour = new THREE.Color();
	places.forEach((place, pennant) => {
		colour.set(place.colour);
		const first = pennant * VERTICES_PER_PENNANT;
		for (let vertex = 0; vertex < VERTICES_PER_PENNANT; vertex++) colours.set([colour.r, colour.g, colour.b], (first + vertex) * 3);
		// Two triangles between each cross-section and the next.
		for (let section = 0; section < SECTIONS - 1; section++) {
			const here = first + section * 2;
			indices.push(here, here + 1, here + 2, here + 2, here + 1, here + 3);
		}
	});
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(positions, 3);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	// Not lit: heraldic colours are meant to be flat and bright, and cloth is seen from both sides.
	const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
	mesh.name = 'Pennants';
	mesh.frustumCulled = false;

	const pennants: Pennants = {
		mesh,
		wave(gusts, windRadians, seconds, still) {
			const windX = Math.cos(windRadians);
			const windZ = Math.sin(windRadians);
			places.forEach((place, pennant) => {
				const strength = still ? 0 : strengthAt(gusts, distanceAlongWind(place.x, place.z, windRadians));
				// 0 hangs straight down, 1 streams straight out.
				const out = Math.min(1, strength / STREAMS_AT);
				// The way the cloth runs from the pole, and the way its height runs: at right
				// angles to it, in the upright plane that holds the wind.
				const runLength = Math.hypot(out, 1 - out);
				const runSide = out / runLength;
				const runDown = (1 - out) / runLength;
				for (let section = 0; section < SECTIONS; section++) {
					const share = section / (SECTIONS - 1);
					const along = share * place.length;
					// The ripple runs down the cloth, grows toward its free end and needs wind.
					const ripple = Math.sin(share * RIPPLES * Math.PI * 2 - seconds * RIPPLE_SPEED + pennant)
						* RIPPLE * place.length * share * strength;
					const centreX = place.x + windX * runSide * along - windZ * ripple;
					const centreY = place.y - runDown * along;
					const centreZ = place.z + windZ * runSide * along + windX * ripple;
					const half = HALF_HOIST * place.length * (1 - share);
					for (let edge = 0; edge < 2; edge++) {
						const side = edge === 0 ? half : -half;
						const at = (pennant * VERTICES_PER_PENNANT + section * 2 + edge) * 3;
						positions[at] = centreX + windX * runDown * side;
						positions[at + 1] = centreY + runSide * side;
						positions[at + 2] = centreZ + windZ * runDown * side;
					}
				}
			});
			position.needsUpdate = true;
		},
	};
	pennants.wave([], 0, 0, true);
	return pennants;
}
