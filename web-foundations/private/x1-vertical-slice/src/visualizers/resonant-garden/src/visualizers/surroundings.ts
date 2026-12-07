import type * as Three from 'three';
import { BED_RADIUS } from '../garden/layout.ts';
import { strengthAt } from '../garden/wind.ts';
import { createBackdrop, HAZE } from './backdrop.ts';
import { createField } from './field.ts';
import { createFlowers } from './flowers.ts';
import { createLife } from './life.ts';
import { createScenery } from './scenery.ts';
import { createStreaks } from './streaks.ts';

/**
 * Everything around the bed, put together: the backdrop, the scenery, what lives in it,
 * the field of grass, wheat and flowers, the drawn wind and the haze that joins the far
 * ground to the sky.
 */

/** Seed for everything around the bed, so the place is the same on each load. Designed. */
const SEED = 7;
/** Fog starts this far from the camera and hides everything by the second distance. Designed. */
const HAZE_NEAR = 16;
const HAZE_FAR = 70;
/** In silence the sky is this bright; the level raises it to 1. Designed. */
const DIM = 0.78;
/** Radians a second the clouds turn in full wind. Designed. */
const CLOUD_DRIFT = 0.02;

export interface SurroundingsFrame {
	/** Gust profile from the simulation; see `strengthAt`. */
	gusts: ArrayLike<number>;
	windRadians: number;
	/** Smoothed level in 0..1. */
	daylight: number;
	deltaSeconds: number;
	reducedMotion: boolean;
}

export interface Surroundings {
	group: Three.Group;
	update(frame: SurroundingsFrame): void;
	/** Draw only these shares, 0..1: `field` of the grass, wheat and flowers, `wilds` of the trees and smaller things and of what lives there. */
	thin(field: number, wilds: number): void;
	/** Give the scene back the fog it had. Call once, when the garden is disposed. */
	leave(): void;
}

export function createSurroundings(THREE: typeof Three, scene: Three.Scene): Surroundings {
	const backdrop = createBackdrop(THREE, SEED);
	const field = createField(THREE, SEED + 1);
	const streaks = createStreaks(THREE, SEED + 2);
	const flowers = createFlowers(THREE, SEED + 3);
	const scenery = createScenery(THREE, SEED + 4);
	const life = createLife(THREE, SEED + 5, scenery.chimneys);
	const group = new THREE.Group();
	group.name = 'Surroundings';
	group.add(backdrop.group, scenery.group, life.group, field.mesh, flowers.mesh, streaks.mesh);

	// Fog belongs to the scene, not to an object in it, so the garden borrows it.
	const fogBefore = scene.fog;
	const haze = new THREE.Color(HAZE);
	const fog = new THREE.Fog(HAZE, HAZE_NEAR, HAZE_FAR);
	scene.fog = fog;
	/** Runs only while there is motion to show, so the shimmer does not jump after a pause. */
	let clock = 0;

	return {
		group,
		update({ gusts, windRadians, daylight, deltaSeconds, reducedMotion }) {
			if (!reducedMotion) clock += deltaSeconds;
			field.blow(gusts, windRadians, clock, reducedMotion);
			flowers.blow(gusts, windRadians, clock, reducedMotion);
			scenery.blow(gusts, windRadians, clock, deltaSeconds, reducedMotion);
			life.stir(gusts, windRadians, clock, deltaSeconds, reducedMotion);
			streaks.flow(gusts, windRadians, deltaSeconds, reducedMotion);
			// The clouds are far above the middle of the garden, so they follow the wind there.
			if (!reducedMotion) backdrop.drift(strengthAt(gusts, BED_RADIUS) * CLOUD_DRIFT * deltaSeconds);
			// Everything that is not lit brightens with the haze, or the horizon would show a line.
			const brightness = DIM + (1 - DIM) * daylight;
			backdrop.light(brightness);
			field.light(brightness);
			flowers.light(brightness);
			scenery.light(brightness);
			life.light(brightness);
			fog.color.copy(haze).multiplyScalar(brightness);
		},
		thin(share, wilds) {
			field.thin(share);
			flowers.thin(share);
			scenery.thin(wilds);
			life.thin(wilds);
		},
		leave() {
			scene.fog = fogBefore;
		},
	};
}
