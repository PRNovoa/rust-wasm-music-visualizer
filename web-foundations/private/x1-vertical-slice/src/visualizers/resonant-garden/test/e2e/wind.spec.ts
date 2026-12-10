import { test, expect, type Page } from '@playwright/test';
import { diagnostic, ready, setRange, threeRegisters } from './support.ts';

// The wind is simulated: a sound enters at the upwind edge of the bed and takes time to cross it.

/** A stem counts as reached once it has bent this far. */
const REACHED = 0.03;

/**
 * Play the three-register file with the wind blowing toward `degrees`, and return for
 * every reed where it stands along x and when the gust reached it, in milliseconds.
 */
async function arrivals(page: Page, degrees: number): Promise<{ x: number; at: number }[]> {
	await ready(page);
	await setRange(page, 'wind', degrees);
	await page.locator('#file').setInputFiles(threeRegisters());
	// Note, on every frame, the first moment each stem is seen bent.
	await page.evaluate((reached) => {
		const state = window as unknown as { orreryTest(): { values: { bends: number[] } }; reachedAt: number[] };
		state.reachedAt = [];
		const watch = () => {
			state.orreryTest().values.bends.forEach((bend, stem) => {
				if (state.reachedAt[stem] === undefined && Math.abs(bend) > reached) state.reachedAt[stem] = performance.now();
			});
			requestAnimationFrame(watch);
		};
		requestAnimationFrame(watch);
	}, REACHED);
	await page.locator('#play').click();
	const { stems, places } = await diagnostic(page);
	const reeds = stems.flatMap((band, stem) => (band === 'bass' ? [stem] : []));
	const seen = () => page.evaluate(() => (window as unknown as { reachedAt: number[] }).reachedAt);
	await expect.poll(async () => { const at = await seen(); return reeds.every((stem) => (at[stem] ?? 0) > 0); }).toBe(true);
	const at = await seen();
	return reeds.map((stem) => ({ x: places[stem]![0], at: at[stem]! }));
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** How much later the gust reached the third of the reeds with the largest x than the third with the smallest. */
function lateness(reeds: { x: number; at: number }[]): { milliseconds: number; distance: number } {
	const byX = [...reeds].sort((a, b) => a.x - b.x);
	const third = Math.floor(byX.length / 3);
	const low = byX.slice(0, third);
	const high = byX.slice(-third);
	return {
		milliseconds: mean(high.map(({ at }) => at)) - mean(low.map(({ at }) => at)),
		distance: mean(high.map(({ x }) => x)) - mean(low.map(({ x }) => x)),
	};
}

test('a gust crosses the garden: the reeds upwind bend before the reeds downwind', async ({ page }) => {
	// Wind toward +x: the reeds at low x are upwind and must move first.
	const east = lateness(await arrivals(page, 0));
	expect(east.distance).toBeGreaterThan(2);
	expect(east.milliseconds).toBeGreaterThan(120);
	// Turned round, the same reeds are downwind: the order reverses, so it is the wind and not the plants.
	const west = lateness(await arrivals(page, 180));
	expect(west.milliseconds).toBeLessThan(-120);
	console.log(`WIND ${JSON.stringify({ east, west })}`);
});

test('the wind profile handed to the scene rises upwind first and is calm in silence', async ({ page }) => {
	await ready(page);
	const gusts = async () => (await diagnostic(page)).values.gusts;
	expect(Math.max(...await gusts())).toBe(0);
	await page.locator('#file').setInputFiles(threeRegisters());
	await page.locator('#play').click();
	await expect.poll(async () => (await gusts())[0]).toBeGreaterThan(0.05);
	await expect.poll(async () => (await gusts()).at(-1)).toBeGreaterThan(0.05);
	await page.locator('#play').click();
	await expect.poll(async () => Math.max(...await gusts()), { timeout: 15000 }).toBeLessThan(0.001);
});
