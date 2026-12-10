import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLayout } from '../src/garden/layout.ts';
import {
	createVisualizer, GROUND_Y, MAX_BEND_RADIANS, type GardenValues,
} from '../src/visualizers/resonant-garden.ts';

const features = { rms: 0, bass: 0, mid: 0, high: 0 };
const counts = { bass: 3, mid: 4, high: 5 };
const stems = createLayout(42, counts);
const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance;

function setup() {
	const scene = new THREE.Scene();
	const visualizer = createVisualizer({ scene, THREE, features, options: { stems } });
	const root = scene.children[0]!;
	const mesh = (name: string) => root.getObjectByName(name) as THREE.InstancedMesh;
	const species = [mesh('Reeds'), mesh('Grasses'), mesh('Stalks')];
	const tips = mesh('Tips');
	const key = root.getObjectByName('Key light') as THREE.DirectionalLight;
	const update = (values: Partial<GardenValues> = {}, reducedMotion = false) =>
		visualizer.update({
			values: { bends: new Float32Array(stems.length), daylight: 0, glow: 0, windRadians: 0, ...values },
			time: 0, delta: 1 / 60, reducedMotion,
		});
	/** Instance matrix of stem `index`, counted across the whole layout. */
	const matrixOf = (index: number) => {
		let local = index;
		for (const instanced of species) {
			if (local < instanced.count) {
				const matrix = new THREE.Matrix4();
				instanced.getMatrixAt(local, matrix);
				return matrix;
			}
			local -= instanced.count;
		}
		throw new Error(`no stem ${index}`);
	};
	const base = (index: number) => new THREE.Vector3().setFromMatrixPosition(matrixOf(index));
	/** The stem's own up axis in world space; its length is the stem's height. */
	const up = (index: number) => new THREE.Vector3().setFromMatrixColumn(matrixOf(index), 1);
	const snapshot = () => [...species, tips].map((instanced) => [...instanced.instanceMatrix.array]);
	const bendOnly = (index: number, bend: number) => {
		const bends = new Float32Array(stems.length);
		bends[index] = bend;
		return bends;
	};
	return { scene, visualizer, root, species, tips, key, update, matrixOf, base, up, snapshot, bendOnly };
}

test('each species is one instanced mesh, and only the stalks carry tips', () => {
	const { species, tips } = setup();
	assert.deepEqual(species.map((instanced) => instanced.count), [3, 4, 5]);
	assert.equal(tips.count, 5);
	for (const instanced of [...species, tips]) assert.ok(instanced.isInstancedMesh);
});

test('at rest every stem stands upright on the ground where the layout planted it', () => {
	const { update, base, up } = setup();
	update();
	stems.forEach((stem, index) => {
		const position = base(index);
		assert.ok(near(position.x, stem.x) && near(position.y, GROUND_Y) && near(position.z, stem.z));
		const axis = up(index);
		assert.ok(near(axis.x, 0) && near(axis.z, 0) && near(axis.y, stem.height), `stem ${index}`);
	});
});

test('a bend leans the stem by that share of the maximum angle, toward the wind', () => {
	const { update, up, bendOnly } = setup();
	for (const degrees of [0, 90, 200]) {
		const windRadians = (degrees * Math.PI) / 180;
		update({ bends: bendOnly(2, 0.5), windRadians });
		const axis = up(2).normalize();
		const lean = Math.acos(axis.y);
		assert.ok(near(lean, 0.5 * MAX_BEND_RADIANS, 1e-4), `angle at ${degrees}°`);
		const horizontal = Math.hypot(axis.x, axis.z);
		assert.ok(near(axis.x / horizontal, Math.cos(windRadians), 1e-4), `x at ${degrees}°`);
		assert.ok(near(axis.z / horizontal, Math.sin(windRadians), 1e-4), `z at ${degrees}°`);
	}
});

test('bending one stem moves no other stem', () => {
	const { update, up, bendOnly } = setup();
	update({ bends: bendOnly(4, 0.8) });
	stems.forEach((stem, index) => {
		if (index === 4) return;
		assert.ok(near(up(index).y, stem.height), `stem ${index} stayed upright`);
	});
	assert.ok(up(4).y < stems[4]!.height);
});

test('a bud takes the same placement as its stalk, so it stays on the end as the stalk bends', () => {
	const { update, species, tips, bendOnly } = setup();
	const firstStalk = counts.bass + counts.mid;
	update({ bends: bendOnly(firstStalk, 0.9), windRadians: 1 });
	const stalk = new THREE.Matrix4();
	const bud = new THREE.Matrix4();
	species[2]!.getMatrixAt(0, stalk);
	tips.getMatrixAt(0, bud);
	assert.deepEqual(bud.elements, stalk.elements);
});

test('at rest a plant is turned the way the layout faced it and scaled evenly by its height', () => {
	const { update, matrixOf } = setup();
	update();
	stems.forEach((stem, index) => {
		const expected = new THREE.Matrix4().compose(
			new THREE.Vector3(stem.x, GROUND_Y, stem.z),
			new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), stem.turn),
			new THREE.Vector3(stem.height, stem.height, stem.height),
		);
		matrixOf(index).elements.forEach((value, element) => {
			assert.ok(near(value, expected.elements[element]!), `stem ${index}, element ${element}`);
		});
	});
});

test('the same values always give the same garden', () => {
	const { update, snapshot, bendOnly } = setup();
	update({ bends: bendOnly(1, 0.3), windRadians: 0.4, daylight: 0.2 });
	const first = snapshot();
	update({ bends: bendOnly(1, 0.9), windRadians: 2, daylight: 0.8 });
	assert.notDeepEqual(snapshot(), first);
	update({ bends: bendOnly(1, 0.3), windRadians: 0.4, daylight: 0.2 });
	assert.deepEqual(snapshot(), first);
});

test('the largest bend the kernel can return never puts a stem below the ground', () => {
	const { update, up } = setup();
	for (const bend of [2, -2]) {
		update({ bends: new Float32Array(stems.length).fill(bend) });
		stems.forEach((_, index) => assert.ok(up(index).y > 0, `stem ${index} at bend ${bend}`));
	}
});

test('reduced motion keeps the garden still while light and tips still follow the sound', () => {
	const { update, snapshot, key, tips } = setup();
	update({}, true);
	const still = snapshot();
	const dim = key.intensity;
	const dark = (tips.material as THREE.MeshStandardMaterial).emissiveIntensity;
	update({ bends: new Float32Array(stems.length).fill(1.4), windRadians: 1, daylight: 0.9, glow: 0.9 }, true);
	assert.deepEqual(snapshot(), still);
	assert.ok(key.intensity > dim);
	assert.ok((tips.material as THREE.MeshStandardMaterial).emissiveIntensity > dark);
});

test('steady fast frames keep the whole garden and its shadows', () => {
	const { visualizer, species, tips, key, root } = setup();
	const values = { bends: new Float32Array(stems.length), daylight: 0, glow: 0, windRadians: 0 };
	for (let i = 0; i < 600; i++) visualizer.update({ values, time: 0, delta: 1 / 60, reducedMotion: false });
	assert.equal(key.castShadow, true);
	assert.deepEqual([...species.map((instanced) => instanced.count), tips.count], [3, 4, 5, 5]);
	assert.equal(root.userData.quality, 0);
});

test('frames that stay slow switch the shadows off first, then thin the plants, and never empty a species', () => {
	const { visualizer, species, tips, key, root } = setup();
	const values = { bends: new Float32Array(stems.length), daylight: 0, glow: 0, windRadians: 0 };
	// Ten frames a second, for the given number of seconds.
	const slow = (seconds: number) => {
		for (let i = 0; i < seconds * 10; i++) visualizer.update({ values, time: 0, delta: 0.1, reducedMotion: false });
	};
	const drawn = () => [...species.map((instanced) => instanced.count), tips.count];
	slow(1);
	assert.equal(key.castShadow, true, 'a second of slow frames is tolerated');
	slow(1);
	assert.equal(key.castShadow, false);
	assert.deepEqual(drawn(), [3, 4, 5, 5]);
	slow(2);
	assert.deepEqual(drawn(), [2, 2, 3, 3], 'half, rounded up');
	slow(2);
	assert.deepEqual(drawn(), [1, 1, 2, 2], 'a quarter, rounded up');
	slow(30);
	assert.deepEqual(drawn(), [1, 1, 2, 2]);
	assert.equal(root.userData.quality, 3);
});

test('one slow frame among fast ones changes nothing, and quality does not come back by itself', () => {
	const { visualizer, species, key } = setup();
	const values = { bends: new Float32Array(stems.length), daylight: 0, glow: 0, windRadians: 0 };
	const frames = (count: number, delta: number) => {
		for (let i = 0; i < count; i++) visualizer.update({ values, time: 0, delta, reducedMotion: false });
	};
	for (let i = 0; i < 100; i++) { frames(1, 0.1); frames(5, 1 / 60); }
	assert.equal(key.castShadow, true);
	frames(40, 0.1);
	assert.equal(species[0]!.count, 2);
	frames(600, 1 / 60);
	assert.equal(key.castShadow, false);
	assert.equal(species[0]!.count, 2);
});

test('missing or non-finite values are drawn as rest', () => {
	const { update, snapshot } = setup();
	update();
	const rest = snapshot();
	update({ bends: [], daylight: Number.NaN, glow: Number.NaN, windRadians: Number.NaN });
	assert.deepEqual(snapshot(), rest);
	update({ bends: new Float32Array(stems.length).fill(Number.NaN) });
	assert.deepEqual(snapshot(), rest);
});

test('resize records the viewport and leaves the garden alone', () => {
	const { visualizer, root, update, snapshot, bendOnly } = setup();
	update({ bends: bendOnly(0, 0.4) });
	const before = snapshot();
	visualizer.resize({ width: 390, height: 500, pixelRatio: 1.5 });
	assert.deepEqual(root.userData.viewport, { width: 390, height: 500, pixelRatio: 1.5 });
	assert.deepEqual(snapshot(), before);
});

test('dispose frees each resource once, empties the scene and is safe to repeat', () => {
	const { scene, visualizer, root, update } = setup();
	const resources = new Set<THREE.BufferGeometry | THREE.Material>();
	const instanced: THREE.InstancedMesh[] = [];
	root.traverse((object) => {
		const mesh = object as THREE.Mesh;
		if (mesh.geometry) resources.add(mesh.geometry);
		if (mesh.material) resources.add(mesh.material as THREE.Material);
		if ((object as THREE.InstancedMesh).isInstancedMesh) instanced.push(object as THREE.InstancedMesh);
	});
	assert.equal(instanced.length, 4);
	const counts = new Map<object, number>([...resources, ...instanced].map((resource) => [resource, 0]));
	for (const resource of counts.keys()) {
		(resource as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => {
			counts.set(resource, counts.get(resource)! + 1);
		});
	}
	visualizer.dispose();
	visualizer.dispose();
	assert.equal(scene.children.length, 0);
	assert.ok([...counts.values()].every((count) => count === 1), [...counts.values()].join(','));
	// Updating after disposal must not throw or touch the scene.
	update({ bends: new Float32Array(stems.length).fill(1) });
	assert.equal(scene.children.length, 0);
});

test('the garden borrows the scene fog for its haze and gives it back', () => {
	const scene = new THREE.Scene();
	const own = new THREE.Fog('#000000', 1, 2);
	scene.fog = own;
	const visualizer = createVisualizer({ scene, THREE, features, options: { stems } });
	assert.notEqual(scene.fog, own);
	assert.ok(scene.fog instanceof THREE.Fog && scene.fog.far > 50, 'haze reaches the horizon');
	visualizer.dispose();
	assert.equal(scene.fog, own);
});

test('the sun is the key light: it shines from where the sun stands', () => {
	const { root, key } = setup();
	const sun = root.getObjectByName('Sun')!;
	assert.ok(key.position.clone().normalize().distanceTo(sun.position.clone().normalize()) < 1e-6);
});

test('wind reaches the field, the birds and the streaks; without it, and under reduced motion, they rest', () => {
	const { root, update } = setup();
	const field = root.getObjectByName('Field') as THREE.Mesh;
	const birds = root.getObjectByName('Birds') as THREE.Mesh;
	/** Where each bird's body is: its head and its tail, the first six of its twelve numbers. Its wing tips come after. */
	const flock = () => [...(birds.geometry.getAttribute('position').array as Float32Array)].filter((_, i) => i % 12 < 6);
	const wind = root.getObjectByName('Wind') as THREE.LineSegments;
	const clouds = root.getObjectByName('Clouds')!;
	const tips = () => [...(field.geometry.getAttribute('position').array as Float32Array)];
	update();
	const rest = tips();
	const gliding = flock();
	const turned = clouds.rotation.y;
	const gusts = new Float32Array(32).fill(1);
	update({ gusts });
	assert.notDeepEqual(tips(), rest);
	assert.notDeepEqual(flock(), gliding, 'the birds fly');
	const flown = flock();
	assert.ok(clouds.rotation.y > turned, 'clouds drift with the wind');
	assert.equal(wind.visible, true);
	const drifted = clouds.rotation.y;
	update({ gusts }, true);
	assert.deepEqual(tips(), rest);
	assert.deepEqual(flock(), flown, 'reduced motion holds the birds where they are');
	assert.equal(wind.visible, false);
	assert.equal(clouds.rotation.y, drifted);
	update();
	assert.deepEqual(tips(), rest);
	assert.deepEqual(flock(), flown, 'and so does calm air');
	assert.equal(clouds.rotation.y, drifted, 'calm air moves no cloud');
});

test('the level brightens the sky and the haze together', () => {
	const { scene, root, update } = setup();
	const sky = (root.getObjectByName('Sky') as THREE.Mesh).material as THREE.MeshBasicMaterial;
	update({ daylight: 0 });
	const dim = { sky: sky.color.r, haze: (scene.fog as THREE.Fog).color.r };
	update({ daylight: 1 });
	const bright = { sky: sky.color.r, haze: (scene.fog as THREE.Fog).color.r };
	assert.ok(bright.sky > dim.sky && bright.haze > dim.haze);
	assert.ok(Math.abs(bright.sky / dim.sky - bright.haze / dim.haze) < 1e-5, 'by the same share');
});

test('slow frames thin the field and the trees before the plants, and what is built stays', () => {
	const { root, species, visualizer } = setup();
	const field = root.getObjectByName('Field') as THREE.Mesh;
	const landmarks = root.getObjectByName('Landmarks') as THREE.Mesh;
	const birds = root.getObjectByName('Birds') as THREE.Mesh;
	const everyBird = birds.geometry.drawRange.count;
	const everything = landmarks.geometry.getAttribute('position').count;
	const full = field.geometry.drawRange.count;
	const slow = (seconds: number) => {
		for (let elapsed = 0; elapsed < seconds; elapsed += 0.1) {
			visualizer.update({
				values: { bends: new Float32Array(stems.length), daylight: 0, glow: 0, windRadians: 0 },
				time: 0, delta: 0.1, reducedMotion: false,
			});
		}
	};
	slow(1.7);
	assert.ok(field.geometry.drawRange.count < full && field.geometry.drawRange.count > 0, 'half the field');
	assert.equal(species[0]!.count, counts.bass, 'every plant still drawn');
	const halfTheTrees = landmarks.geometry.drawRange.count;
	assert.ok(halfTheTrees < everything && halfTheTrees > everything * 0.3, 'about half the trees');
	assert.ok(birds.geometry.drawRange.count < everyBird && birds.visible, 'and fewer birds');
	slow(1.7);
	assert.equal(field.visible, false);
	slow(1.7);
	const built = landmarks.geometry.drawRange.count;
	assert.ok(built > 0 && built < halfTheTrees * 0.5, 'only what is built is left');
	assert.equal(landmarks.visible, true);
	assert.equal(birds.visible, false, 'nothing alive is drawn at the lowest step');
});
