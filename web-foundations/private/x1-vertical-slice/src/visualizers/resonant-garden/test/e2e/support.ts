import { expect, type Page } from '@playwright/test';

/** What the page reports through `window.orreryTest()` when opened with `?test`. */
export interface Diagnostics {
	playing: boolean;
	state: string;
	time: number;
	geometries: number;
	quality: number;
	resilience: number;
	stems: string[];
	/** Where each stem stands on the ground: x and z. */
	places: [number, number][];
	values: { bends: number[]; gusts: number[]; daylight: number; glow: number; windRadians: number };
	features: { rms: number; bass: number; mid: number; high: number };
	/** The host's labelled clocks; times are null until the audio context exists. */
	clocks: { ready: boolean; contextState: string; trackTimeSeconds: number; contextTimeSeconds: number | null; presentationContextSeconds: number | null; presentationMode: string };
}

export const diagnostic = (page: Page): Promise<Diagnostics> =>
	page.evaluate(() => (window as unknown as { orreryTest(): Diagnostics }).orreryTest());

/** Open the page in test mode and wait until the kernel and the test tone are loaded. */
export async function ready(page: Page): Promise<void> {
	await page.goto('?test');
	await expect(page.locator('#play')).toBeEnabled();
}

export async function setRange(page: Page, id: string, value: number): Promise<void> {
	await page.locator(`#${id}`).fill(String(value));
	await page.locator(`#${id}`).dispatchEvent('input');
}

/** A generated 8 s file with a low, a middle and a high tone together, so every species moves. */
export function threeRegisters(): { name: string; mimeType: string; buffer: Buffer } {
	const rate = 48000;
	const count = rate * 8;
	const buffer = Buffer.alloc(44 + count * 2);
	buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
	buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
	buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
	for (let i = 0; i < count; i++) {
		const time = i / rate;
		const value = (Math.sin(2 * Math.PI * 100 * time) + Math.sin(2 * Math.PI * 660 * time) + Math.sin(2 * Math.PI * 4500 * time)) * 0.2;
		buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
	}
	return { name: 'three-registers.wav', mimeType: 'audio/wav', buffer };
}
