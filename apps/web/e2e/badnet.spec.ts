// The app on a bad link, with everything saved: it opens, moves and shows cards from the device, whatever the network
// does. The browser reaches the app and Convex through proxies (badnet.ts) that slow the link down, let answers start
// and then stop (trickle), or swallow everything (stall); Playwright's own network controls miss the requests of a
// service worker. The limits are generous for slow CI runners: what they rule out is waiting for the network, which
// in these modes takes longer than that or for ever. scripts/badnet-lab.ts measures the same steps in milliseconds.
// @offline
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { BadNet, type NetMode } from './badnet';
import { slot } from './slot';
import { STORAGE } from './support';

const S = slot();
const ORIGIN = `http://localhost:${String(S.appPort)}`;
/** Answered from the device, on a slow machine. */
const SOON = { timeout: 8000 };

const app = new BadNet({ port: S.appPort + 1000, target: S.appPort });
const convex = new BadNet({ port: S.convexPort + 1000, target: S.convexPort });
const link = (mode: NetMode): void => {
	app.set(mode);
	convex.set(mode);
};

let profile = '';
let context: BrowserContext | null = null;

/** A fresh browser process over the same profile, as when the phone opens the installed app. */
async function launch(): Promise<Page> {
	context = await chromium.launchPersistentContext(profile, {
		viewport: { width: 393, height: 830 },
		args: [
			`--host-resolver-rules=MAP localhost:${String(S.appPort)} 127.0.0.1:${String(S.appPort + 1000)},MAP 127.0.0.1:${String(S.convexPort)} 127.0.0.1:${String(S.convexPort + 1000)}`,
		],
	});
	return context.pages()[0] ?? (await context.newPage());
}
async function quit(): Promise<void> {
	await context?.close();
	context = null;
}

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
async function open(page: Page): Promise<void> {
	await page.goto(ORIGIN, { waitUntil: 'commit' });
	await expect(sections(page)).toBeVisible(SOON);
}
async function tap(page: Page, section: string): Promise<void> {
	await sections(page).getByRole('link', { name: section }).click({ noWaitAfter: true });
	await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible(SOON);
}
/** A mark on the document, gone if the page loads again. */
const mark = (page: Page): Promise<void> =>
	page.evaluate(() => {
		document.documentElement.dataset['alive'] = 'yes';
	});
const expectSameDocument = (page: Page): Promise<void> =>
	expect(page.locator('html')).toHaveAttribute('data-alive', 'yes');

test.describe('bad link @offline', () => {
	test.describe.configure({ mode: 'serial' });

	test.beforeAll(async () => {
		test.setTimeout(120_000);
		await app.listen();
		await convex.listen();
		profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atr-badnet-'));
		// On a good link, once: sign in (the guest writes nothing), let the worker install, save the offline copy.
		const page = await launch();
		const state = JSON.parse(fs.readFileSync(STORAGE.guest, 'utf8')) as {
			cookies: Parameters<BrowserContext['addCookies']>[0];
		};
		await context?.addCookies(state.cookies);
		await open(page);
		await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
		await page.goto(`${ORIGIN}/prep/offline`);
		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(page.getByTestId('offline-state')).toHaveText('Saved', { timeout: 90_000 });
		await quit();
	});
	test.afterEach(async () => {
		await quit();
		link('good');
	});
	test.afterAll(async () => {
		await app.close();
		await convex.close();
		fs.rmSync(profile, { recursive: true, force: true });
	});

	for (const mode of ['slow', 'trickle', 'stall'] as const) {
		test(`${mode}: the app opens and the first tap answers`, async () => {
			link(mode);
			const page = await launch();
			await open(page);
			await tap(page, 'Money');
		});

		test(`${mode}: coming back to the app blocks nothing and reloads nothing; a saved card opens`, async () => {
			const page = await launch();
			await open(page);
			await page.waitForLoadState('networkidle');
			await mark(page);
			link(mode);
			// The refresh on focus runs at most every 5 s, counted from the start.
			await page.waitForTimeout(5500);
			app.resetCounters();
			await page.evaluate(() => {
				window.dispatchEvent(new Event('focus'));
			});
			await tap(page, 'Places');
			await page.locator('[data-place-open]').first().click({ noWaitAfter: true });
			const card = page.frameLocator('[data-sheet] iframe');
			await expect(card.locator('h1')).toBeVisible(SOON);
			await expect(page.locator('[data-sheet-loading]')).toHaveCount(0, SOON);
			await page.keyboard.press('Escape');
			await tap(page, 'Money');
			// The focus did ask the server for something: the test is about that not mattering.
			expect(app.requests).toBeGreaterThan(0);
			await page.waitForTimeout(2000);
			await expectSameDocument(page);
		});
	}

	test('nothing saved and no network: the app says so, and opens by itself once the network is back', async () => {
		test.setTimeout(60_000);
		let page = await launch();
		await open(page);
		await page.goto(`${ORIGIN}/healthz`);
		await page.evaluate(
			() =>
				new Promise<void>((resolve, reject) => {
					const gone = indexedDB.deleteDatabase('atr-content');
					gone.onsuccess = () => {
						resolve();
					};
					gone.onerror = () => {
						reject(new Error('atr-content could not be deleted'));
					};
				}),
		);
		await quit();
		link('offline');
		page = await launch();
		await page.goto(ORIGIN, { waitUntil: 'commit' });
		await expect(page.getByRole('heading', { name: 'The trip did not load' })).toBeVisible({
			timeout: 15_000,
		});
		await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
		// Not a sign-out: only the server can say that.
		expect(new URL(page.url()).pathname).toBe('/');
		link('good');
		await expect(sections(page)).toBeVisible({ timeout: 25_000 });
	});
});

test.describe('a phone that still runs a build from before the app shell', () => {
	test.use({ storageState: STORAGE.guest });

	test('its data requests fail, which makes it load the page anew; its worker saves no shell without scripts', async ({
		request,
	}) => {
		for (const p of ['/__data.json', '/trip/itinerary/__data.json'])
			expect((await request.get(p, { maxRedirects: 0 })).status(), p).toBe(410);
		// That worker saves a 200 and nothing else.
		for (const p of ['/', '/trip/itinerary'])
			expect((await request.get(p, { maxRedirects: 0 })).status(), p).toBe(203);
		expect((await request.get('/app-shell', { maxRedirects: 0 })).status()).toBe(200);
	});

	test('the app pages it saved go away with the first start of this build @offline', async ({
		page,
	}) => {
		await page.goto('/healthz');
		await page.evaluate(async () => {
			for (const name of ['pages', 'offline']) {
				const cache = await caches.open(name);
				for (const p of ['/', '/trip/itinerary', '/trip/itinerary/__data.json', '/place/x'])
					await cache.put(p, new Response('old'));
			}
		});
		await page.goto('/');
		await expect(sections(page)).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(async () => {
					const left: string[] = [];
					for (const name of ['pages', 'offline'])
						for (const req of await (await caches.open(name)).keys())
							left.push(`${name} ${new URL(req.url).pathname}`);
					return left.filter((l) => !/ \/(place|area)\//.test(l) || l.endsWith('/place/x'));
				}),
			)
			.toEqual(['pages /place/x', 'offline /place/x']);
	});
});
