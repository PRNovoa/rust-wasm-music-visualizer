import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { diagnostic, ready, setRange, threeRegisters } from './support.ts';

// Release checks for A3: the things the brief asks to be evidenced beyond behaviour.

test('a whole session leaves the console clean', async ({ page }) => {
	const messages: string[] = [];
	page.on('pageerror', (error) => messages.push(`uncaught: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() !== 'error' && message.type() !== 'warning') return;
		// Without a GPU, the browser's software renderer warns about its own speed ("GPU stall due
		// to ReadPixels"). It does not appear on a real GPU, and the page never reads pixels.
		if (/GL Driver Message \(OpenGL, Performance/.test(message.text())) return;
		messages.push(`${message.type()}: ${message.text()}`);
	});
	await ready(page);
	await page.locator('#file').setInputFiles(threeRegisters());
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	await setRange(page, 'seek', 3);
	await page.locator('#loop').check();
	await setRange(page, 'resilience', 0.6);
	await setRange(page, 'wind', 135);
	await page.locator('#motion').check();
	await page.locator('#motion').uncheck();
	// Two files the page must refuse: not audio at all, and audio in name only.
	await page.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio') });
	await expect(page.locator('#status')).toContainText('non-empty audio');
	await page.locator('#file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('broken header') });
	await expect(page.locator('#status')).toContainText('Cannot decode');
	await page.locator('#play').click();
	await page.locator('#reset').click();
	await page.getByRole('link', { name: 'See how it works' }).click();
	await expect(page.getByRole('heading', { name: 'From sound to garden' })).toBeVisible();
	expect(messages).toEqual([]);
});

test('the keyboard alone reaches both garden controls from page load and changes them', async ({ page }) => {
	await ready(page);
	// Tab from the top of the page until the control has focus; fail if it is never reached.
	const tabTo = async (id: string) => {
		for (let presses = 0; presses < 40; presses++) {
			await page.keyboard.press('Tab');
			if (await page.evaluate((target) => document.activeElement?.id === target, id)) return;
		}
		throw new Error(`Tab never reached #${id}`);
	};
	await tabTo('resilience');
	// The focused control shows the page's focus ring.
	expect(await page.locator('#resilience').evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('solid');
	await page.keyboard.press('ArrowRight');
	expect((await diagnostic(page)).resilience).toBeCloseTo(0.3);
	await tabTo('wind');
	await page.keyboard.press('End');
	expect((await diagnostic(page)).values.windRadians).toBeCloseTo(2 * Math.PI);
	await page.keyboard.press('Home');
	expect((await diagnostic(page)).values.windRadians).toBe(0);
});

test('every control has a name, and status and errors live in announced regions', async ({ page }) => {
	await ready(page);
	await page.getByText('Camera controls', { exact: true }).click();
	const unnamed = await page.evaluate(() => {
		const controls = [...document.querySelectorAll<HTMLElement>('button, input, summary, canvas[tabindex], a[href]')];
		return controls
			.filter((control) => {
				const input = control as HTMLInputElement;
				const name = control.getAttribute('aria-label') ?? input.labels?.[0]?.textContent ?? control.textContent ?? '';
				return name.trim() === '';
			})
			.map((control) => control.id || control.outerHTML.slice(0, 60));
	});
	expect(unnamed).toEqual([]);
	await expect(page.getByRole('status').filter({ hasText: /test tone|Choose/i })).toHaveCount(1);
	await page.locator('#file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('broken header') });
	await expect(page.locator('#status')).toHaveAttribute('role', 'status');
	await expect(page.locator('#status')).toContainText('Cannot decode');
	await expect(page.locator('#render-error')).toHaveAttribute('role', 'alert');
});

test('the page has no WCAG A or AA violations that axe can detect', async ({ page }) => {
	await ready(page);
	await page.getByText('Camera controls', { exact: true }).click();
	const open = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	expect(open.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
	await page.locator('#help-toggle').click();
	const help = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	expect(help.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
});

test('a file that is not audio is refused and the current track keeps playing', async ({ page }) => {
	await ready(page);
	await page.locator('#file').setInputFiles(threeRegisters());
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	await page.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio') });
	await expect(page.locator('#status')).toContainText('non-empty audio');
	await expect(page.locator('#track-name')).toHaveText('three-registers.wav');
	expect((await diagnostic(page)).playing).toBe(true);
});

test('a file that cannot be decoded says so, keeps the controls usable and the test tone recovers', async ({ page }) => {
	await ready(page);
	await page.locator('#file').setInputFiles(threeRegisters());
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	// The browser only finds out a file is broken by loading it, so it replaces the track.
	await page.locator('#file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('broken header') });
	await expect(page.locator('#status')).toContainText('Cannot decode');
	await expect(page.locator('#status')).toContainText('use the test tone');
	expect((await diagnostic(page)).playing).toBe(false);
	for (const id of ['file', 'music', 'fixture', 'mute', 'reset', 'gain', 'resilience', 'wind', 'motion']) {
		await expect(page.locator(`#${id}`)).toBeEnabled();
	}
	await setRange(page, 'wind', 90);
	expect((await diagnostic(page)).values.windRadians).toBeCloseTo(Math.PI / 2);
	await page.locator('#fixture').click();
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).values.bends[0]).toBeGreaterThan(0.1);
});

test('losing and restoring the graphics context, and replacing the track, leave no extra geometry behind', async ({ page }) => {
	await ready(page);
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	const before = (await diagnostic(page)).geometries;
	await page.locator('#scene').evaluate((canvas: HTMLCanvasElement) => {
		const extension = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
		extension.loseContext();
		setTimeout(() => extension.restoreContext(), 300);
	});
	await expect(page.locator('#render-error')).toBeVisible();
	await expect(page.locator('#render-error')).toBeHidden();
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
	// A new context holds only what has been drawn since. On a slow machine the garden has
	// stopped drawing part of the scene by now, so there can be fewer geometries, never more.
	const restored = (await diagnostic(page)).geometries;
	expect(restored).toBeGreaterThan(0);
	expect(restored).toBeLessThanOrEqual(before);
	for (let i = 0; i < 3; i++) {
		await page.locator('#file').setInputFiles(threeRegisters());
		await page.locator('#play').click();
		await page.locator('#reset').click();
	}
	await page.locator('#play').click();
	await expect.poll(async () => (await diagnostic(page)).values.bends[0]).toBeGreaterThan(0.1);
	expect((await diagnostic(page)).geometries).toBe(restored);
});

test('the stage is redrawn in the same frame it is resized, so it never shows empty', async ({ page }) => {
	await ready(page);
	// Resizing a canvas empties it. Read it back right after the page has handled a resize,
	// before the browser shows the frame: an emptied canvas reads as all zeros.
	const colour = await page.locator('#scene').evaluate((canvas: HTMLCanvasElement) => new Promise<number>((resolve) => {
		let first = true;
		// Created after the page's own observer, so on each resize it runs after the page's.
		const observer = new ResizeObserver(() => {
			if (first) {
				// Observing reports the current size once; only then change it.
				first = false;
				canvas.style.height = `${canvas.clientHeight - 40}px`;
				return;
			}
			observer.disconnect();
			const gl = canvas.getContext('webgl2')!;
			const row = new Uint8Array(gl.drawingBufferWidth * 4);
			gl.readPixels(0, Math.floor(gl.drawingBufferHeight / 3), gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
			let sum = 0;
			for (let i = 0; i < row.length; i += 4) sum += row[i]! + row[i + 1]! + row[i + 2]!;
			resolve(sum);
		});
		observer.observe(canvas);
	}));
	expect(colour).toBeGreaterThan(0);
});
