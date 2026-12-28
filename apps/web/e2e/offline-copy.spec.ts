// The offline copy: the app saves every place and area page by itself once it opens online, so they open with no
// network even if they were never visited, as every screen does, also for one date; the header's cloud says when the
// copy is up to date; an update fetches only what changed and loses nothing; one saved photo answers every width; Sync now and Remove work by hand.
// Runs as the guest (the download writes nothing). Automatic updates are off under Playwright unless
// localStorage `atr-offline-auto` is `on`.
// @offline
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { STORAGE } from './support';

const PLACE = '/place/harbin-ice-world';

async function controlled(page: Page): Promise<void> {
	await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
		timeout: 20_000,
	});
}

const cloud = (page: Page) => page.getByTestId('offline-indicator');

test.describe('offline copy @offline', () => {
	test.use({ storageState: STORAGE.guest });

	test('opening the app online saves everything by itself; then it all opens offline', async ({
		page,
		context,
	}) => {
		test.setTimeout(120_000);
		await context.addInitScript(() => {
			if (localStorage.getItem('atr-offline-auto') === null)
				localStorage.setItem('atr-offline-auto', 'on');
		});
		await page.goto('/');
		await controlled(page);
		// The screen is there at once; the copy follows in the background.
		await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced', { timeout: 90_000 });
		await expect(cloud(page)).toHaveAccessibleName('Offline copy up to date');
		await expect(cloud(page)).toHaveAttribute('href', '/prep/offline');

		await context.setOffline(true);
		await page.close();
		const cold = await context.newPage();

		// Never opened online.
		await cold.goto('/money');
		await expect(cold.getByRole('heading', { level: 1, name: 'Money' })).toBeVisible();
		await expect(cloud(cold)).toHaveAttribute('data-status', 'synced');
		await cold.goto(PLACE);
		await expect(cold.locator('h1')).toContainText('Harbin Ice');
		await cold.goto(`${PLACE}?embed=1`);
		await expect(cold.locator('html')).toHaveAttribute('data-embed', '1');
		await cold.goto('/area/harbin');
		await expect(cold.locator('h1')).toBeVisible();

		// A screen for one date opens as itself.
		await cold.goto('/today/2027-01-30');
		await expect(cold).toHaveURL(/\/today\/2027-01-30$/);
		await expect(cold.getByRole('heading', { level: 1 })).toBeVisible();
		await cold.goto('/trip');
		await expect(cold).toHaveURL(/\/trip\/itinerary$/);
		await expect(cold.getByRole('heading', { level: 1, name: 'Itinerary' })).toBeVisible();

		// One saved photo answers every width: up to its own, and larger ones when there is no better.
		const widths = await cold.evaluate(async () => {
			const cache = await caches.open('offline');
			await cache.put(
				'/media/e2e-test/photo.webp',
				new Response('saved-1280', {
					headers: { 'content-type': 'image/webp', 'x-atr-width': '1280' },
				}),
			);
			const read = async (w: number): Promise<string> => {
				const res = await fetch(`/media/e2e-test/photo-${String(w)}.webp`);
				return `${String(res.status)} ${await res.text()}`;
			};
			const out = [await read(640), await read(2048)];
			await cache.delete('/media/e2e-test/photo.webp');
			return out;
		});
		expect(widths).toEqual(['200 saved-1280', '200 saved-1280']);
		await context.setOffline(false);
	});

	test('Sync now saves the copy by hand, and Remove forgets it', async ({ page }) => {
		test.setTimeout(120_000);
		await page.goto('/prep/offline');
		await controlled(page);
		await expect(page.getByRole('heading', { level: 1, name: 'Offline' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Offline', exact: true })).toHaveAttribute(
			'aria-current',
			'page',
		);
		await expect(page.getByTestId('offline-state')).toHaveText('Not saved yet');
		await expect(cloud(page)).toHaveAttribute('data-status', 'none');
		await page.waitForLoadState('networkidle');

		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(page.getByTestId('offline-state')).toHaveText('Saved', { timeout: 90_000 });
		await expect(page.getByText('Up to date', { exact: true })).toBeVisible();
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced');

		await page.getByRole('button', { name: 'Remove from this device' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
		await expect(page.getByTestId('offline-state')).toHaveText('Not saved yet');
		await expect(cloud(page)).toHaveAttribute('data-status', 'none');
	});

	/** Save a copy by hand, and collect the addresses that later updates ask for. */
	async function saved(page: Page, context: BrowserContext): Promise<string[]> {
		await page.goto('/prep/offline');
		await controlled(page);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced', { timeout: 90_000 });
		const asked: string[] = [];
		context.on('request', (r) => {
			if (r.headers()['x-atr-offline'] !== undefined) asked.push(new URL(r.url()).pathname);
		});
		return asked;
	}
	/** Open the app again with automatic updates on, and wait for the next look at the server's list. */
	async function update(page: Page): Promise<void> {
		await page.evaluate(() => {
			localStorage.setItem('atr-offline-auto', 'on');
		});
		const list = page.waitForResponse('**/api/offline', { timeout: 30_000 });
		await page.goto('/');
		await list;
	}
	/** Change the record of the copy as a test needs it. */
	const editRecord = (page: Page, drop: string[], set: Record<string, unknown>): Promise<void> =>
		page.evaluate(
			async ([keys, more]) => {
				const cache = await caches.open('offline');
				const res = await cache.match('/__offline/meta.json');
				const meta = (await res?.json()) as Record<string, unknown>;
				const left = Object.fromEntries(Object.entries(meta).filter(([k]) => !keys.includes(k)));
				await cache.put('/__offline/meta.json', Response.json({ ...left, ...more }));
			},
			[drop, set] as const,
		);

	test('one changed card costs one page; when that fails, the old page still opens', async ({
		page,
		context,
	}) => {
		test.setTimeout(150_000);
		const asked = await saved(page, context);
		await page.evaluate(async (path) => {
			const cache = await caches.open('offline');
			const now = await cache.match(path);
			const html = (await now?.text()) ?? '';
			await cache.put(
				path,
				new Response(html.replace('</h1>', ' (before)</h1>'), {
					headers: { 'content-type': 'text/html; charset=utf-8', 'x-atr-tag': 'before' },
				}),
			);
		}, PLACE);
		await editRecord(page, ['etag'], { content: 'before' });

		// The link breaks before the new page is here.
		await context.route(`**${PLACE}`, (route) => route.abort());
		await update(page);
		await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(1);
		expect(new Set(asked)).toEqual(new Set([PLACE]));
		await expect(cloud(page)).toHaveAttribute('data-status', 'stale');
		await context.setOffline(true);
		await page.goto(PLACE);
		await expect(page.locator('h1')).toContainText('(before)');
		await context.setOffline(false);

		await context.unroute(`**${PLACE}`);
		asked.length = 0;
		await page.goto('/');
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced', { timeout: 30_000 });
		// The worker may have refreshed the page behind its opening; the update asks for nothing else.
		expect(asked.filter((p) => p !== PLACE)).toEqual([]);
		await context.setOffline(true);
		await page.goto(PLACE);
		await expect(page.locator('h1')).not.toContainText('(before)');
		await context.setOffline(false);
	});

	test('a copy from before tags is kept as it is: nothing is fetched again', async ({
		page,
		context,
	}) => {
		test.setTimeout(150_000);
		const asked = await saved(page, context);
		const before = await page.evaluate(async () => {
			const cache = await caches.open('offline');
			for (const req of await cache.keys()) {
				const url = new URL(req.url);
				const res = await cache.match(req);
				if (res === undefined || url.pathname.startsWith('/__offline')) continue;
				const headers = new Headers(res.headers);
				headers.delete('x-atr-tag');
				const body = await res.blob();
				await cache.put(req, new Response(body, { headers }));
				if (!/^\/(place|area)\//.test(url.pathname)) continue;
				const sheet = await fetch(`${url.pathname}?embed=1`);
				await cache.put(`${url.pathname}?embed=1`, new Response(await sheet.blob(), { headers }));
			}
			return (await cache.keys()).map((r) => r.url).filter((u) => !u.includes('?'));
		});
		await editRecord(page, ['format', 'etag', 'checkedAt'], { version: 'an-older-build' });
		await update(page);
		await expect
			.poll(
				() =>
					page.evaluate(async () => {
						const keys = await (await caches.open('offline')).keys();
						return keys.filter((r) => r.url.includes('?')).length;
					}),
				{ timeout: 30_000 },
			)
			.toBe(0);
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced');
		expect(asked).toEqual([]);
		const after = await page.evaluate(async () =>
			(await (await caches.open('offline')).keys()).map((r) => r.url),
		);
		expect(new Set(after)).toEqual(new Set(before));
	});

	test('a file the site does not have is told, not asked for on every start', async ({
		page,
		context,
	}) => {
		test.setTimeout(150_000);
		const script = /\/embed\/place\.js$/;
		await context.route(script, (route) => route.fulfill({ status: 404 }));
		await page.goto('/prep/offline');
		await controlled(page);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Sync now' }).click();
		// Once may be a deploy under way.
		await expect(cloud(page)).toHaveAttribute('data-status', 'stale', { timeout: 90_000 });
		const asked = await saved(page, context);
		await expect(page.getByTestId('offline-missing')).toContainText('missing');
		await editRecord(page, ['etag', 'checkedAt'], {});
		await update(page);
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced');
		await page.waitForTimeout(2000);
		expect(asked).toEqual([]);
	});

	test('a page from the old server during a deploy does not count as up to date', async ({
		page,
		context,
	}) => {
		test.setTimeout(150_000);
		const asked = await saved(page, context);
		const forget = (): Promise<void> =>
			page.evaluate(async (path) => {
				await (await caches.open('offline')).delete(path);
			}, PLACE);
		const old = (headers: Record<string, string>) =>
			context.route(`**${PLACE}`, (route) =>
				route.fulfill({
					headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
					body: '<h1>The old text</h1>',
				}),
			);
		const savedPage = (): Promise<string | undefined> =>
			page.evaluate(async (path) => {
				const res = await (await caches.open('offline')).match(path);
				return res?.text();
			}, PLACE);

		// The list has not changed, but a page is gone from the copy: the 304 is not taken for an answer.
		await forget();
		await editRecord(page, ['checkedAt'], {});
		await old({ 'x-atr-tag': 'old' });
		await update(page);
		await expect(cloud(page)).toHaveAttribute('data-status', 'stale', { timeout: 30_000 });
		expect(new Set(asked)).toEqual(new Set([PLACE]));
		expect(await savedPage()).toContain('The old text');

		// A server from before tags: nothing would tell later that this page is an old one.
		await context.unroute(`**${PLACE}`);
		await forget();
		await old({});
		await update(page);
		await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(1);
		await expect(cloud(page)).toHaveAttribute('data-status', 'stale');
		expect(await savedPage()).toBeUndefined();

		await context.unroute(`**${PLACE}`);
		await page.goto('/');
		await expect(cloud(page)).toHaveAttribute('data-status', 'synced', { timeout: 30_000 });
		expect(await savedPage()).not.toContain('The old text');
	});

	test('every file whose bytes can change comes with the tag on the list', async ({ page }) => {
		const list = (await (await page.request.get('/api/offline')).json()) as {
			tags: Record<string, string>;
		};
		const one = (start: string): string =>
			Object.keys(list.tags).find((u) => u.startsWith(start)) ?? start;
		for (const url of [
			'/place/',
			'/area/',
			'/map/',
			'/area-map/',
			'/route-map/',
			'/assets/',
			'/embed/',
		].map(one)) {
			const res = await page.request.get(url);
			expect(res.headers()['x-atr-tag'], url).toBe(list.tags[url]);
		}
	});

	test('a phone without room says so, and keeps what fits', async ({ page }) => {
		test.setTimeout(120_000);
		await page.addInitScript(() => {
			// 31 MB left, of which the app keeps 30 for itself.
			navigator.storage.estimate = () => Promise.resolve({ quota: 131e6, usage: 100e6 });
		});
		await page.goto('/prep/offline');
		await controlled(page);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Sync now' }).click();
		await expect(page.getByText('This device has no room for the rest of the copy.')).toBeVisible({
			timeout: 60_000,
		});
		await expect(cloud(page)).toHaveAttribute('data-status', 'full');
		const kept = await page.evaluate(async () => {
			const cache = await caches.open('offline');
			return (await cache.keys()).filter((r) => r.url.includes('/place/')).length;
		});
		expect(kept).toBeGreaterThan(0);
	});
});

test('the list is for members: a made-up session cookie is refused @offline', async ({
	playwright,
	baseURL,
}) => {
	const visitor = await playwright.request.newContext({
		...(baseURL === undefined ? {} : { baseURL }),
		extraHTTPHeaders: {
			cookie: 'better-auth.session_token=made-up; better-auth.convex_jwt=made-up',
		},
	});
	const res = await visitor.get('/api/offline', { maxRedirects: 0 });
	// 503 when the sign-in service cannot tell; never the list.
	expect([401, 503]).toContain(res.status());
	expect(await res.text()).not.toContain('/place/');
	await visitor.dispose();
});
