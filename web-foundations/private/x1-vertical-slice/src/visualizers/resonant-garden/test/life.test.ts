import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BED_RADIUS } from '../src/garden/layout.ts';
import { GUST_SAMPLES } from '../src/garden/simulation.ts';
import { createLife, FLOCKS, PUFFS, type Chimney } from '../src/visualizers/life.ts';
import { groundAt } from '../src/visualizers/terrain.ts';

const calm = new Float32Array(GUST_SAMPLES);
const gale = new Float32Array(GUST_SAMPLES).fill(1);
const chimneys: Chimney[] = [{ x: 12, y: 2, z: -9, size: 1 }, { x: -14, y: 1.5, z: 6, size: 0.8 }];
type Life = ReturnType<typeof createLife>;
const mesh = (life: Life, name: string) => life.group.getObjectByName(name) as THREE.Mesh;
const numbers = (life: Life, name: string) => [...(mesh(life, name).geometry.getAttribute('position').array as Float32Array)];
/** Every bird or butterfly has four corners: head, tail and the two wing tips. */
const winged = (life: Life, name: string) => {
	const flat = numbers(life, name);
	return Array.from({ length: flat.length / 12 }, (_, i) => ({
		head: flat.slice(i * 12, i * 12 + 3), tail: flat.slice(i * 12 + 3, i * 12 + 6),
		left: flat.slice(i * 12 + 6, i * 12 + 9), right: flat.slice(i * 12 + 9, i * 12 + 12),
	}));
};
const middle = (a: number[], b: number[]) => a.map((value, axis) => (value + b[axis]!) / 2);
/** The middle of each puff of smoke, chimney by chimney and from the lowest up. */
const puffs = (life: Life) => {
	const flat = numbers(life, 'Smoke');
	const each = flat.length / (chimneys.length * PUFFS);
	return Array.from({ length: chimneys.length * PUFFS }, (_, puff) => {
		const sum = [0, 0, 0];
		for (let i = puff * each; i < (puff + 1) * each; i += 3) for (let axis = 0; axis < 3; axis++) sum[axis]! += flat[i + axis]!;
		return sum.map((value) => value / (each / 3));
	});
};
const all = (life: Life) => ['Birds', 'Butterflies', 'Smoke'].flatMap((name) => numbers(life, name));

test('in calm air, with no gust profile and under reduced motion nothing alive moves', () => {
	const life = createLife(THREE, 3, chimneys);
	const rest = all(life);
	life.stir(calm, 0.7, 4, 0.5, false);
	assert.deepEqual(all(life), rest);
	life.stir([], 0.7, 9, 0.5, false);
	assert.deepEqual(all(life), rest);
	life.stir(gale, 0.7, 12, 0.5, true);
	assert.deepEqual(all(life), rest);
});

test('the same seed gives the same birds and butterflies, another seed different ones', () => {
	for (const name of ['Birds', 'Butterflies']) {
		assert.deepEqual(numbers(createLife(THREE, 3, chimneys), name), numbers(createLife(THREE, 3, chimneys), name));
		assert.notDeepEqual(numbers(createLife(THREE, 3, chimneys), name), numbers(createLife(THREE, 4, chimneys), name));
	}
});

test('wind carries each flock round its own circle, above the trees, and beats its wings', () => {
	const life = createLife(THREE, 3, chimneys);
	const before = winged(life, 'Birds');
	// At rest the wings are level: a bird glides.
	for (const bird of before) assert.ok(Math.abs(bird.left[1]! - bird.right[1]!) < 1e-6 && Math.abs(bird.left[1]! - middle(bird.head, bird.tail)[1]!) < 1e-6);
	let beaten = 0;
	for (let frame = 0; frame < 30; frame++) {
		life.stir(gale, 0, frame / 30, 1 / 30, false);
		const now = winged(life, 'Birds');
		if (now.some((bird) => Math.abs(bird.left[1]! - middle(bird.head, bird.tail)[1]!) > 0.05)) beaten++;
	}
	assert.ok(beaten > 15, `wings were off level in ${beaten} of 30 frames`);
	const after = winged(life, 'Birds');
	let bird = 0;
	for (const flock of FLOCKS) {
		for (let member = 0; member < flock.birds; member++, bird++) {
			const [x, y, z] = middle(after[bird]!.head, after[bird]!.tail);
			const was = middle(before[bird]!.head, before[bird]!.tail);
			const moved = Math.hypot(x! - was[0]!, z! - was[2]!);
			assert.ok(moved > 1 && moved < 12, `bird ${bird} flew ${moved} in a second`);
			// Still on its circle, give or take its place in the formation.
			const away = Math.hypot(x! - flock.x, z! - flock.z);
			assert.ok(Math.abs(away - flock.radius) < 3.5, `bird ${bird} is ${away} from the middle of a circle of ${flock.radius}`);
			assert.ok(y! > groundAt(x!, z!) + 3, `bird ${bird} flies at ${y}`);
		}
	}
});

test('butterflies sit with folded wings in calm air, rise and wander in wind, and come back when it drops', () => {
	const life = createLife(THREE, 3, chimneys);
	const rest = winged(life, 'Butterflies');
	assert.ok(rest.length > 12, `${rest.length} butterflies`);
	for (const butterfly of rest) {
		const [x, y, z] = middle(butterfly.head, butterfly.tail);
		// Outside the bed, at the height of a flower's head, wings up and together.
		assert.ok(Math.hypot(x!, z!) > BED_RADIUS, 'not in the bed');
		assert.ok(y! > groundAt(x!, z!) + 0.5 && y! < groundAt(x!, z!) + 1.3, `rests at ${y! - groundAt(x!, z!)} above the ground`);
		assert.ok(butterfly.left[1]! > y! && butterfly.right[1]! > y!, 'wings folded upward');
		assert.ok(Math.hypot(butterfly.left[0]! - butterfly.right[0]!, butterfly.left[2]! - butterfly.right[2]!) < 0.12, 'wing tips close together');
	}
	for (let frame = 0; frame < 40; frame++) life.stir(gale, 1, frame / 30, 1 / 30, false);
	const flying = winged(life, 'Butterflies');
	flying.forEach((butterfly, i) => {
		const now = middle(butterfly.head, butterfly.tail);
		const home = middle(rest[i]!.head, rest[i]!.tail);
		const away = Math.hypot(now[0]! - home[0]!, now[1]! - home[1]!, now[2]! - home[2]!);
		assert.ok(away > 0.05 && away < 1.6, `butterfly ${i} is ${away} from its flower`);
		assert.ok(now[1]! >= home[1]! - 1e-6, 'never below the flower it left');
	});
	life.stir(calm, 1, 2, 1 / 30, false);
	winged(life, 'Butterflies').forEach((butterfly, i) => {
		const now = middle(butterfly.head, butterfly.tail);
		const home = middle(rest[i]!.head, rest[i]!.tail);
		for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(now[axis]! - home[axis]!) < 1e-5, `butterfly ${i} is back`);
	});
});

test('smoke rises straight from each chimney in calm air and bends the way the wind blows, more the higher it is', () => {
	const life = createLife(THREE, 3, chimneys);
	const straight = puffs(life);
	chimneys.forEach((chimney, c) => {
		for (let puff = 0; puff < PUFFS; puff++) {
			const [x, y, z] = straight[c * PUFFS + puff]!;
			assert.ok(Math.hypot(x! - chimney.x, z! - chimney.z) < 0.1 * chimney.size, 'above the chimney, give or take');
			assert.ok(y! > (puff === 0 ? chimney.y : straight[c * PUFFS + puff - 1]![1]!), 'each puff higher than the last');
		}
	});
	for (const wind of [0, Math.PI / 2, 2.5]) {
		life.stir(gale, wind, 0, 1 / 30, false);
		const bent = puffs(life);
		chimneys.forEach((chimney, c) => {
			let last = 0;
			for (let puff = 0; puff < PUFFS; puff++) {
				const [x, y, z] = bent[c * PUFFS + puff]!;
				const along = (x! - chimney.x) * Math.cos(wind) + (z! - chimney.z) * Math.sin(wind);
				assert.ok(along > last, `puff ${puff} is ${along} downwind, the one below ${last}`);
				assert.ok(Math.abs(y! - straight[c * PUFFS + puff]![1]!) < 1e-5, 'the wind does not lift or lower it');
				last = along;
			}
			assert.ok(last > 0.6, `the top of the smoke is ${last} downwind`);
			const top = bent[c * PUFFS + PUFFS - 1]!;
			const across = -(top[0]! - chimney.x) * Math.sin(wind) + (top[2]! - chimney.z) * Math.cos(wind);
			assert.ok(Math.abs(across) < 0.3, `and ${across} to the side`);
		});
	}
});

test('life can be thinned, down to nothing, and dimmed with the sky', () => {
	const life = createLife(THREE, 3, chimneys);
	const full = ['Birds', 'Butterflies', 'Smoke'].map((name) => mesh(life, name).geometry.drawRange.count);
	life.thin(0.5);
	['Birds', 'Butterflies', 'Smoke'].forEach((name, i) => {
		const count = mesh(life, name).geometry.drawRange.count;
		assert.ok(count > 0 && count <= full[i]! * 0.6, `${name}: ${count} of ${full[i]}`);
	});
	life.thin(0);
	for (const name of ['Birds', 'Butterflies', 'Smoke']) assert.equal(mesh(life, name).visible, false, name);
	life.thin(1);
	for (const name of ['Birds', 'Butterflies', 'Smoke']) assert.equal(mesh(life, name).visible, true, name);
	life.light(0.5);
	for (const name of ['Birds', 'Butterflies', 'Smoke']) {
		assert.ok(Math.abs((mesh(life, name).material as THREE.MeshBasicMaterial).color.g - 0.5) < 1e-6, name);
	}
});
