import type * as Three from 'three';
import { GROUND_RADIUS, GROUND_Y, random } from '../garden/layout.ts';
import { merge } from './build.ts';
import { groundAt } from './terrain.ts';

/**
 * Everything far away: the sky, the sun, the clouds, the hills and the meadow the bed
 * sits in. None of it listens to a band; the garden only brightens it with the level
 * and lets the wind carry the clouds. All shapes, sizes and colours here are Designed.
 */

/** Where the sun stands, as a direction from the garden. The key light shines from here. */
export const SUN_DIRECTION: readonly [number, number, number] = [-0.5, 0.17, -0.85];
/** Colour of the distance. The fog, the horizon of the sky and the far ground all use it. */
export const HAZE = '#cdd4c4';
export const SKY_RADIUS = 95;
const MEADOW_RADIUS = SKY_RADIUS - 2;

const SKY_LOW = '#6fa6d3';
const SKY_HIGH = '#1f528a';
const SUN_GLOW = '#ffe0a3';

export interface Backdrop {
	group: Three.Group;
	/** Brightness of the sky and sun: 1 is as designed. */
	light(brightness: number): void;
	/** Turn the clouds around the garden by this angle, in radians. */
	drift(radians: number): void;
}

/** A dome seen from inside: haze at the horizon, blue above, and a glow around the sun. */
function createSky(THREE: typeof Three, sun: Three.Vector3): Three.Mesh {
	const dome = new THREE.SphereGeometry(SKY_RADIUS, 48, 24);
	const position = dome.getAttribute('position');
	const haze = new THREE.Color(HAZE);
	const low = new THREE.Color(SKY_LOW);
	const high = new THREE.Color(SKY_HIGH);
	const glow = new THREE.Color(SUN_GLOW);
	const colour = new THREE.Color();
	const direction = new THREE.Vector3();
	const colours: number[] = [];
	const { smoothstep } = THREE.MathUtils;
	for (let i = 0; i < position.count; i++) {
		direction.fromBufferAttribute(position, i).normalize();
		// 0 at the horizon, 1 straight up. Below the horizon the ground hides the dome.
		const up = Math.max(0, direction.y);
		colour.copy(haze).lerp(low, smoothstep(up, 0, 0.2)).lerp(high, smoothstep(up, 0.12, 0.8));
		// Brighter the closer a point is to the sun, but not on the horizon line itself,
		// which has to stay the colour of the haze all the way round.
		const facing = Math.max(0, direction.dot(sun));
		// A tight bright ring round the sun and a wide faint warmth around that.
		colour.lerp(glow, (facing ** 60 * 0.9 + facing ** 6 * 0.22) * smoothstep(up, 0, 0.06));
		colours.push(colour.r, colour.g, colour.b);
	}
	dome.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
	// Fog would paint the whole dome the colour of the haze: it is the farthest thing there is.
	const sky = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({
		vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false,
	}));
	sky.name = 'Sky';
	return sky;
}

function createSun(THREE: typeof Three, direction: Three.Vector3): Three.Mesh {
	const disc = new THREE.CircleGeometry(2.6, 40);
	// Turn the disc itself to face the garden, so the mesh needs no rotation.
	disc.lookAt(direction);
	// Brighter than white, so it stays white after the renderer's tone mapping.
	const material = new THREE.MeshBasicMaterial({ color: '#fff3d6', fog: false, side: THREE.DoubleSide });
	material.color.multiplyScalar(4);
	const sun = new THREE.Mesh(disc, material);
	sun.name = 'Sun';
	sun.position.copy(direction).multiplyScalar(SKY_RADIUS - 3);
	return sun;
}

/**
 * The ground from the edge of the bed out to the horizon. It follows the shape of the
 * land, is greener near and drier far, and has patches so that it is not one colour.
 */
function createMeadow(THREE: typeof Three): Three.Mesh {
	const AROUND = 96;
	// Circles round the bed, close together near it, where the land has detail to show.
	const radii: number[] = [];
	for (let radius = GROUND_RADIUS; radius < MEADOW_RADIUS; radius *= 1.11) radii.push(radius);
	radii.push(MEADOW_RADIUS);
	const near = new THREE.Color('#5d7040');
	const far = new THREE.Color('#8a8a58');
	const lush = new THREE.Color('#3f6a34');
	const colour = new THREE.Color();
	const positions: number[] = [];
	const colours: number[] = [];
	const indices: number[] = [];
	radii.forEach((radius, circle) => {
		for (let step = 0; step < AROUND; step++) {
			const angle = (step / AROUND) * Math.PI * 2;
			const x = Math.cos(angle) * radius;
			const z = Math.sin(angle) * radius;
			positions.push(x, groundAt(x, z), z);
			// Most of the change happens in the first twenty units, where it can be seen.
			colour.lerpColors(near, far, Math.min(1, (radius - GROUND_RADIUS) / 20));
			// Patches of richer green, larger than a plant and smaller than a swell. None at the
			// rim of the bed, whose ground has to match.
			const patch = 0.5 + 0.5 * Math.sin(x * 0.55 + Math.sin(z * 0.4) * 2) * Math.sin(z * 0.47 + 1);
			colour.lerp(lush, patch * 0.45 * Math.min(1, (radius - GROUND_RADIUS) / 2));
			colours.push(colour.r, colour.g, colour.b);
			if (circle === 0) continue;
			// Two triangles between this circle and the one inside it.
			const here = circle * AROUND + step;
			const next = circle * AROUND + ((step + 1) % AROUND);
			indices.push(here - AROUND, next - AROUND, here, here, next - AROUND, next);
		}
	});
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	// The slopes face the sun or turn from it, which is what makes the relief visible.
	geometry.computeVertexNormals();
	const meadow = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
	meadow.name = 'Meadow';
	return meadow;
}

/** Two rings of hills, one behind the other. The fog makes the far one paler. */
function createHills(THREE: typeof Three, next: () => number): Three.Mesh {
	const positions: number[] = [];
	const colours: number[] = [];
	const indices: number[] = [];
	const rings = [
		{ radius: 40, low: 0.8, high: 3.4, colour: '#4a6243' },
		{ radius: 58, low: 2.2, high: 6.5, colour: '#5f7868' },
	];
	const STEPS = 144;
	for (const ring of rings) {
		const colour = new THREE.Color(ring.colour);
		// Paler at the foot, where mist would lie.
		const foot = colour.clone().lerp(new THREE.Color(HAZE), 0.45);
		// A skyline from a few waves of different lengths. Whole numbers of waves fit
		// round the circle, so the end meets the start.
		const waves = [2, 3, 5, 9, 14].map((count) => ({ count, phase: next() * Math.PI * 2, weight: 1 / Math.sqrt(count) }));
		const total = waves.reduce((sum, wave) => sum + wave.weight, 0);
		const first = positions.length / 3;
		for (let step = 0; step < STEPS; step++) {
			const angle = (step / STEPS) * Math.PI * 2;
			let level = 0;
			for (const wave of waves) level += wave.weight * Math.sin(angle * wave.count + wave.phase);
			const height = ring.low + (ring.high - ring.low) * (0.5 + 0.5 * level / total);
			const x = Math.cos(angle) * ring.radius;
			const z = Math.sin(angle) * ring.radius;
			// One vertex at the foot and one on the skyline.
			positions.push(x, GROUND_Y, z, x, GROUND_Y + height, z);
			colours.push(foot.r, foot.g, foot.b, colour.r, colour.g, colour.b);
			const here = first + step * 2;
			const there = first + ((step + 1) % STEPS) * 2;
			indices.push(here, here + 1, there, there, here + 1, there + 1);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
	geometry.setIndex(indices);
	// Flat colour: far hills are silhouettes, and the fog does the shading.
	const hills = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
	hills.name = 'Hills';
	return hills;
}

/** A ring of clouds, each a row of flattened balls. One mesh, so drifting is one rotation. */
function createClouds(THREE: typeof Three, next: () => number): Three.Mesh {
	const between = (min: number, max: number) => min + (max - min) * next();
	const CLOUDS = 17;
	const PUFFS = 5;
	const parts: Three.BufferGeometry[] = [];
	const place = new THREE.Matrix4();
	const turn = new THREE.Matrix4();
	for (let cloud = 0; cloud < CLOUDS; cloud++) {
		// Spread round the circle, each pushed a little off its even place.
		const angle = ((cloud + between(-0.3, 0.3)) / CLOUDS) * Math.PI * 2;
		const radius = between(44, 78);
		// Most are low over the hills; every third is a higher, smaller one.
		const high = cloud % 3 === 2;
		const height = high ? between(22, 30) : between(9, 19);
		const scale = high ? 0.6 : 1;
		// Seen from the garden, the row of puffs runs sideways.
		turn.makeRotationY(-angle + Math.PI / 2);
		for (let puff = 0; puff < PUFFS; puff++) {
			const ball = new THREE.SphereGeometry(scale, 12, 7);
			// Wider than tall, and biggest in the middle of the row.
			const size = 1 - Math.abs(puff - (PUFFS - 1) / 2) / PUFFS;
			ball.scale(between(3, 4.6) * size, between(1.3, 2) * size, between(2, 3.2) * size);
			ball.translate((puff - (PUFFS - 1) / 2) * 2.6 * scale, between(-0.3, 0.5), between(-0.6, 0.6));
			ball.applyMatrix4(turn);
			place.makeTranslation(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
			ball.applyMatrix4(place);
			parts.push(ball);
		}
	}
	// The glow of its own keeps the shaded side from going grey; no fog, they are above the haze.
	const clouds = new THREE.Mesh(merge(THREE, parts), new THREE.MeshLambertMaterial({
		color: '#ffffff', emissive: '#a39a94', fog: false,
	}));
	clouds.name = 'Clouds';
	return clouds;
}

export function createBackdrop(THREE: typeof Three, seed: number): Backdrop {
	const next = random(seed);
	const sunDirection = new THREE.Vector3(...SUN_DIRECTION).normalize();
	const sky = createSky(THREE, sunDirection);
	const sun = createSun(THREE, sunDirection);
	const clouds = createClouds(THREE, next);
	const group = new THREE.Group();
	group.name = 'Backdrop';
	group.add(sky, sun, createMeadow(THREE), createHills(THREE, next), clouds);
	const skyMaterial = sky.material as Three.MeshBasicMaterial;
	const sunMaterial = sun.material as Three.MeshBasicMaterial;
	const sunColour = sunMaterial.color.clone();

	return {
		group,
		light(brightness) {
			// A material's colour multiplies its vertex colours, so a grey dims the whole dome.
			skyMaterial.color.setScalar(brightness);
			sunMaterial.color.copy(sunColour).multiplyScalar(brightness);
		},
		drift(radians) {
			clouds.rotation.y += radians;
		},
	};
}
