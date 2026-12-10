import type * as Three from 'three';
import { GROUND_RADIUS, GROUND_Y, type PlantedStem } from '../garden/layout.ts';
import type { Band, Features } from '../garden/simulation.ts';
import { SUN_DIRECTION } from './backdrop.ts';
import { budGeometry, grassGeometry, reedGeometry, stalkGeometry } from './plants.ts';
import { createSurroundings } from './surroundings.ts';

/** What the host hands the garden each frame. No audio or DOM reaches this module. */
export interface GardenValues {
	/** Bend of each stem, in the order of `options.stems`. Rest is 0. */
	bends: ArrayLike<number>;
	/** Smoothed overall level in 0..1; brightens the scene. */
	daylight: number;
	/** Smoothed high-band level in 0..1; lights the tips of the stalks. */
	glow: number;
	/** Direction the wind blows and the stems lean toward, as an angle in the ground plane. 0 is +x. */
	windRadians: number;
	/** Strength of the wind along its path, from the simulation. Left out, the air is calm. */
	gusts?: ArrayLike<number>;
}

export interface VisualizerContext {
	scene: Three.Scene;
	THREE: typeof Three;
	/** Refreshed by the host before every update. Unused: `values` carries everything. */
	features: Readonly<Features>;
	options: { stems: readonly PlantedStem[] };
}

export interface UpdateFrame {
	values: GardenValues;
	/** Media time in seconds. */
	time: number;
	/** Seconds since the previous frame, bounded by the host. */
	delta?: number;
	reducedMotion: boolean;
}

export interface Visualizer {
	update(frame: UpdateFrame): void;
	resize(viewport: { width: number; height: number; pixelRatio: number }): void;
	dispose(): void;
}

/**
 * Lean of a stem at bend 1, in radians. Designed. The kernel bounds a bend to
 * -2..2, so twice this value must stay under a quarter turn to keep stems above ground.
 */
export const MAX_BEND_RADIANS = 0.7;
export { GROUND_Y };
/** The bed's ground goes from this colour in the middle to the colour of the meadow at its rim. */
const GROUND_CENTRE = '#4f6340';
const GROUND_RIM = '#5d7040';
const CALM: ArrayLike<number> = [];
/** Each plant's colours are multiplied by a tint between these two, so no two look stamped. */
const TINT_COOL = '#cfe8d8';
const TINT_WARM = '#fff4d2';

/**
 * When frames stay slower than SLOW_FRAME_SECONDS for PATIENCE_SECONDS, the garden draws
 * one step less: first without shadows and with half the field's grass and flowers
 * and half the trees, then half and then a quarter of the plants, with no grass around
 * them and a quarter and then none of the trees. Measured without a GPU, the trees are
 * the costliest thing around the bed; see docs/evidence/setting.md.
 * Designed. It never steps back up, so the picture cannot flicker between two levels.
 * Only what is drawn changes: the simulation still moves every stem.
 */
const SLOW_FRAME_SECONDS = 1 / 20;
const PATIENCE_SECONDS = 1.5;
const QUALITY: readonly { shadows: boolean; share: number; field: number; wilds: number }[] = [
	{ shadows: true, share: 1, field: 1, wilds: 1 },
	{ shadows: false, share: 1, field: 0.5, wilds: 0.5 },
	{ shadows: false, share: 0.5, field: 0, wilds: 0.25 },
	{ shadows: false, share: 0.25, field: 0, wilds: 0 },
];

/** Instanced mesh name and shape of each species. Shapes are one unit tall; see plants.ts. */
const LOOK: Readonly<Record<Band, { name: string; shape: (THREE: typeof Three) => Three.BufferGeometry }>> = {
	bass: { name: 'Reeds', shape: reedGeometry },
	mid: { name: 'Grasses', shape: grassGeometry },
	high: { name: 'Stalks', shape: stalkGeometry },
};
const ORDER: readonly Band[] = ['bass', 'mid', 'high'];

const finite = (value: number | undefined) => (Number.isFinite(value) ? (value as number) : 0);
const unit = (value: number | undefined) => Math.min(1, Math.max(0, finite(value)));

/** The bed: a disc of ground that meets the meadow around it at its rim. */
function createGround(THREE: typeof Three): Three.Mesh {
	// A disc has one vertex in the middle and the rest on the rim, so two colours make a
	// gradient, and the rim takes the meadow's colour so that no edge shows.
	const disc = new THREE.CircleGeometry(GROUND_RADIUS, 64);
	const centre = new THREE.Color(GROUND_CENTRE);
	const rim = new THREE.Color(GROUND_RIM);
	const shades: number[] = [];
	for (let i = 0; i < disc.getAttribute('position').count; i++) {
		const shade = i === 0 ? centre : rim;
		shades.push(shade.r, shade.g, shade.b);
	}
	disc.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
	const ground = new THREE.Mesh(
		disc, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
	);
	ground.name = 'Ground';
	ground.rotation.x = -Math.PI / 2;
	ground.position.y = GROUND_Y;
	ground.receiveShadow = true;
	return ground;
}

/**
 * One instanced mesh for a species: one plant shape, drawn once per stem with its own
 * placement and tint. The shape carries the species' colours on its vertices.
 * `first` is where the species starts in the layout.
 */
function createSpecies(THREE: typeof Three, stems: readonly PlantedStem[], band: Band) {
	const look = LOOK[band];
	const first = Math.max(stems.findIndex((stem) => stem.band === band), 0);
	const count = stems.filter((stem) => stem.band === band).length;
	// Leaves are single sheets, so both of their faces are drawn.
	const material = new THREE.MeshStandardMaterial({
		vertexColors: true, roughness: 0.8, side: THREE.DoubleSide,
	});
	const mesh = new THREE.InstancedMesh(look.shape(THREE), material, count);
	mesh.name = look.name;
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	// Instances move every frame, so the bounds computed once would go stale.
	mesh.frustumCulled = false;
	const cool = new THREE.Color(TINT_COOL);
	const warm = new THREE.Color(TINT_WARM);
	const colour = new THREE.Color();
	for (let i = 0; i < count; i++) {
		mesh.setColorAt(i, colour.lerpColors(cool, warm, stems[first + i]!.tint));
	}
	return { mesh, first, total: count };
}

/** The buds are their own mesh only because they glow: they need a material of their own. */
function createTips(THREE: typeof Three, count: number) {
	const material = new THREE.MeshStandardMaterial({
		vertexColors: true, emissive: '#f2c14e', emissiveIntensity: 0.2, roughness: 0.4,
	});
	const mesh = new THREE.InstancedMesh(budGeometry(THREE), material, count);
	mesh.name = 'Tips';
	mesh.castShadow = true;
	mesh.frustumCulled = false;
	return { mesh, material };
}

/** A soft fill from the sky and the ground, and the sun as the key light that casts the shadows. */
function createLights(THREE: typeof Three) {
	const fill = new THREE.HemisphereLight('#d6e6f2', '#8a8558', 2.2);
	const key = new THREE.DirectionalLight('#ffdca8', 1.5);
	key.name = 'Key light';
	// A directional light shines from its position toward the origin: put it where the sun is.
	key.position.set(...SUN_DIRECTION).normalize().multiplyScalar(12);
	key.castShadow = true;
	key.shadow.mapSize.set(2048, 2048);
	key.shadow.camera.left = key.shadow.camera.bottom = -GROUND_RADIUS;
	key.shadow.camera.right = key.shadow.camera.top = GROUND_RADIUS;
	key.shadow.normalBias = 0.02;
	return { fill, key };
}

/** Free every geometry and material under `root`, each one once. */
function freeResources(root: Three.Object3D): void {
	const geometries = new Set<Three.BufferGeometry>();
	const materials = new Set<Three.Material>();
	root.traverse((object) => {
		const mesh = object as Three.Mesh;
		if (mesh.geometry) geometries.add(mesh.geometry);
		if (mesh.material) materials.add(mesh.material as Three.Material);
	});
	geometries.forEach((geometry) => geometry.dispose());
	materials.forEach((material) => material.dispose());
}

/**
 * Returns a function to call once a frame with the seconds it took. It counts slow
 * frames in a row and, after enough of them, calls `stepDown` with the next level.
 */
function createFrameWatch(stepDown: (level: (typeof QUALITY)[number], index: number) => void) {
	let level = 0;
	let slowSeconds = 0;
	return (delta: number): void => {
		slowSeconds = delta > SLOW_FRAME_SECONDS ? slowSeconds + delta : 0;
		if (slowSeconds <= PATIENCE_SECONDS || level === QUALITY.length - 1) return;
		level++;
		slowSeconds = 0;
		stepDown(QUALITY[level]!, level);
	};
}

export function createVisualizer({ scene, THREE, options }: VisualizerContext): Visualizer {
	const { stems } = options;
	const root = new THREE.Group();
	root.name = 'Resonant Garden';
	scene.add(root);

	const species = ORDER.map((band) => createSpecies(THREE, stems, band));
	const stalks = species[2]!;
	const { mesh: tips, material: tipMaterial } = createTips(THREE, stalks.mesh.count);
	const { fill, key } = createLights(THREE);
	const surroundings = createSurroundings(THREE, scene);
	root.add(surroundings.group, createGround(THREE), ...species.map(({ mesh }) => mesh), tips, fill, key);

	// Scratch objects reused every frame: update() allocates nothing.
	const matrix = new THREE.Matrix4();
	const position = new THREE.Vector3();
	const quaternion = new THREE.Quaternion();
	const facing = new THREE.Quaternion();
	const scale = new THREE.Vector3();
	const axis = new THREE.Vector3();
	const vertical = new THREE.Vector3(0, 1, 0);

	const watchFrameTime = createFrameWatch(({ shadows, share, field, wilds }, level) => {
		key.castShadow = shadows;
		surroundings.thin(field, wilds);
		// Stems are planted in random order, so drawing the first part of each species thins it evenly.
		for (const { mesh, total } of species) mesh.count = Math.ceil(total * share);
		tips.count = stalks.mesh.count;
		root.userData.quality = level;
	});
	root.userData.quality = 0;

	let disposed = false;
	return {
		update({ values, delta, reducedMotion }) {
			if (disposed) return;
			watchFrameTime(finite(delta));
			// Leaning the vertical toward the wind means turning around the horizontal
			// axis at right angles to it.
			const wind = finite(values.windRadians);
			const windX = Math.cos(wind);
			const windZ = Math.sin(wind);
			axis.set(windZ, 0, -windX);

			for (const { mesh, first } of species) {
				for (let i = 0; i < mesh.count; i++) {
					const stem = stems[first + i]!;
					// Reduced motion keeps the shape still; light and glow still tell the story.
					const bend = reducedMotion ? 0 : finite(values.bends[first + i]);
					// Turn the plant to face its own way, then lean the whole plant from its base.
					facing.setFromAxisAngle(vertical, stem.turn);
					quaternion.setFromAxisAngle(axis, bend * MAX_BEND_RADIANS).multiply(facing);
					position.set(stem.x, GROUND_Y, stem.z);
					scale.setScalar(stem.height);
					matrix.compose(position, quaternion, scale);
					mesh.setMatrixAt(i, matrix);
					// A bud is modelled in its stalk's space, so it takes the same placement.
					if (mesh === stalks.mesh) tips.setMatrixAt(i, matrix);
				}
				mesh.instanceMatrix.needsUpdate = true;
			}
			tips.instanceMatrix.needsUpdate = true;

			key.intensity = 1.5 + unit(values.daylight) * 3.5;
			tipMaterial.emissiveIntensity = 0.2 + unit(values.glow) * 2.2;
			surroundings.update({
				gusts: values.gusts ?? CALM, windRadians: wind, daylight: unit(values.daylight),
				deltaSeconds: Math.max(0, finite(delta)), reducedMotion,
			});
		},
		resize(viewport) {
			// The host owns the camera and renderer size; nothing here depends on resolution.
			root.userData.viewport = { ...viewport };
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			scene.remove(root);
			surroundings.leave();
			freeResources(root);
			// An instanced mesh also owns GPU buffers for its matrices and colours.
			for (const { mesh } of species) mesh.dispose();
			tips.dispose();
			key.shadow.map?.dispose();
			root.clear();
		},
	};
}
