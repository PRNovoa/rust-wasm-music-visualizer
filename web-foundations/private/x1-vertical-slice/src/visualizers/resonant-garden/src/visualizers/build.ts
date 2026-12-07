import type * as Three from 'three';

/** Helpers for building one mesh out of many simple shapes, and the colours those shapes share. */

export const STONE = '#b9b2a2';
export const STONE_DARK = '#958f82';
export const SLATE = '#4d5896';
export const TILE = '#a8523a';
export const THATCH = '#b59a58';
export const PLASTER = '#e6dcc0';
export const TIMBER = '#5b4030';
export const WINDOW = '#2b2a33';

/** Give every corner of a shape one colour, so shapes of different colours can share a material. */
export function paint<Shape extends Three.BufferGeometry>(
	THREE: typeof Three, shape: Shape, colour: Three.ColorRepresentation,
): Shape {
	const { r, g, b } = new THREE.Color(colour);
	const count = shape.getAttribute('position').count;
	const colours = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) colours.set([r, g, b], i * 3);
	shape.setAttribute('color', new THREE.BufferAttribute(colours, 3));
	return shape;
}

/**
 * One geometry out of several, so that they cost one draw call. The parts are freed.
 * Colours are kept when every part was painted.
 */
export function merge(THREE: typeof Three, parts: Three.BufferGeometry[]): Three.BufferGeometry {
	const coloured = parts.every((part) => part.hasAttribute('color'));
	const positions: number[] = [];
	const normals: number[] = [];
	const colours: number[] = [];
	for (const part of parts) {
		// Without an index every triangle lists its own three corners, so lists can be joined.
		const plain = part.index ? part.toNonIndexed() : part;
		for (const value of plain.getAttribute('position').array) positions.push(value);
		for (const value of plain.getAttribute('normal').array) normals.push(value);
		if (coloured) for (const value of plain.getAttribute('color').array) colours.push(value);
		if (plain !== part) plain.dispose();
		part.dispose();
	}
	const merged = new THREE.BufferGeometry();
	merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
	if (coloured) merged.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
	return merged;
}

/**
 * Push every corner of a round shape in or out a little, so it stops being a perfect
 * ball. Call it while the shape is still centred on 0, 0, 0. The push depends only on
 * the direction of the corner, so corners that triangles share stay together.
 */
export function lumpy<Shape extends Three.BufferGeometry>(shape: Shape, amount: number, phase: number): Shape {
	const position = shape.getAttribute('position');
	for (let i = 0; i < position.count; i++) {
		const x = position.getX(i);
		const y = position.getY(i);
		const z = position.getZ(i);
		const length = Math.hypot(x, y, z) || 1;
		const push = 1 + (amount / 3) * (
			Math.sin((x / length) * 4 + phase) + Math.sin((y / length) * 5 + phase * 1.7) + Math.sin((z / length) * 4.5 + phase * 2.3)
		);
		position.setXYZ(i, x * push, y * push, z * push);
	}
	return shape;
}

/**
 * Give a shape flat faces with sharp edges between them. Round shapes come shaded as
 * if they were smooth, which is wrong for a roof or a cut stone. The shape is replaced.
 */
export function faceted(shape: Three.BufferGeometry): Three.BufferGeometry {
	// Without an index no two triangles share a corner, so each face gets its own direction.
	const flat = shape.index ? shape.toNonIndexed() : shape;
	if (flat !== shape) shape.dispose();
	flat.computeVertexNormals();
	return flat;
}

/** A ridged roof lying along x: `length` long, `width` across and `rise` high, with its eaves at height 0. */
export function ridge(THREE: typeof Three, length: number, width: number, rise: number): Three.BufferGeometry {
	// A cylinder with three sides is a prism with a triangle for its ends. Turned, one
	// corner of the triangle points up: 1 above the middle, the other two 0.5 below it.
	const prism = new THREE.CylinderGeometry(1, 1, length, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
	return faceted(prism.translate(0, 0.5, 0).scale(1, rise / 1.5, width / Math.sqrt(3)));
}
