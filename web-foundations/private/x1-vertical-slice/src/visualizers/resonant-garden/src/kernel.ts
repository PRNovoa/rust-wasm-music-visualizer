/**
 * The functions exported by the Rust kernel in `rust/src/lib.rs`.
 * Every argument and result is a 32-bit float. The kernel keeps no state:
 * the caller passes a stem's previous position and velocity on every call.
 */
export interface Kernel {
	/** Exponential smoothing toward `input`, 0..1. */
	smooth(previous: number, input: number, deltaSeconds: number, tauSeconds: number): number;
	/** Curve from a feature in 0..1 to the bend a stem is pushed toward, 0..1. */
	bend_target(energy: number): number;
	/** New position of a damped spring after `deltaSeconds`, -2..2. */
	spring_position(
		position: number,
		velocity: number,
		target: number,
		deltaSeconds: number,
		frequencyHz: number,
		dampingRatio: number,
	): number;
	/** New velocity of the same spring, for the same arguments. */
	spring_velocity(
		position: number,
		velocity: number,
		target: number,
		deltaSeconds: number,
		frequencyHz: number,
		dampingRatio: number,
	): number;
}

type KernelFunction = (...args: number[]) => number;

/** Instantiate the compiled kernel and check that every expected function is there. */
export async function instantiateKernel(bytes: BufferSource): Promise<Kernel> {
	const { instance } = await WebAssembly.instantiate(bytes);
	const exported = (name: keyof Kernel): KernelFunction => {
		const value = instance.exports[name];
		if (typeof value !== 'function') throw new Error(`Missing kernel export: ${name}`);
		// WebAssembly types an export as a bare Function; the kernel's are f32 in, f32 out.
		return value as KernelFunction;
	};
	return {
		smooth: exported('smooth'),
		bend_target: exported('bend_target'),
		spring_position: exported('spring_position'),
		spring_velocity: exported('spring_velocity'),
	};
}

/** Fetch and instantiate the kernel. Throws with a short reason the host can show. */
export async function loadKernel(url: string): Promise<Kernel> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	// An ArrayBuffer also works on static hosts that serve .wasm with the wrong MIME type.
	return instantiateKernel(await response.arrayBuffer());
}
