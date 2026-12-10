import { expect, test } from '@playwright/test';
import { diagnostic, ready } from './support.ts';

test('Play starts with the garden\'s own music, which moves all three registers; the test tone is one click away', async ({ page }) => {
	await ready(page);
	await expect(page.locator('#track-name')).toHaveText('Meadow dance');
	await expect.poll(async () => (await diagnostic(page) as unknown as { duration: number }).duration).toBeCloseTo(36, 1);
	// Note on every frame how far the plants of each register have bent at most.
	await page.evaluate(() => {
		const state = window as unknown as { orreryTest(): { stems: string[]; values: { bends: number[] } }; most: Record<string, number> };
		state.most = { bass: 0, mid: 0, high: 0 };
		const watch = () => {
			const { stems, values } = state.orreryTest();
			values.bends.forEach((bend, stem) => { state.most[stems[stem]!] = Math.max(state.most[stems[stem]!]!, Math.abs(bend)); });
			requestAnimationFrame(watch);
		};
		requestAnimationFrame(watch);
	});
	const most = (band: string) => page.evaluate((name) => (window as unknown as { most: Record<string, number> }).most[name]!, band);
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	// Drum, drone and bourdon move the reeds, the plucked string the grasses, the jingles the stalks; all play from the first bar.
	await expect.poll(() => most('bass'), { timeout: 20000 }).toBeGreaterThan(0.15);
	await expect.poll(() => most('mid'), { timeout: 20000 }).toBeGreaterThan(0.1);
	await expect.poll(() => most('high'), { timeout: 20000 }).toBeGreaterThan(0.1);
	await page.locator('#fixture').click();
	await expect(page.locator('#track-name')).toHaveText('Studio test tone');
	expect((await diagnostic(page)).playing).toBe(false);
	await page.locator('#music').click();
	await expect(page.locator('#track-name')).toHaveText('Meadow dance');
});

test('the clocks are labelled: none before Play, then track and context time both advance', async ({ page }) => {
	await ready(page);
	expect((await diagnostic(page)).clocks.ready).toBe(false);
	await expect(page.locator('#clock-readout')).toHaveText('Clocks: AudioContext starts on Play');
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).clocks.ready).toBe(true);
	const early = (await diagnostic(page)).clocks;
	await expect.poll(async () => (await diagnostic(page)).clocks.trackTimeSeconds).toBeGreaterThan(early.trackTimeSeconds + 0.5);
	const late = (await diagnostic(page)).clocks;
	expect(late.contextTimeSeconds!).toBeGreaterThan(early.contextTimeSeconds!);
	// What reaches the ear is never ahead of the context's own clock.
	expect(late.presentationContextSeconds!).toBeLessThanOrEqual(late.contextTimeSeconds!);
	await expect(page.locator('#clock-readout')).toContainText(/Clocks · track \d+\.\d\ds · context/);
});
