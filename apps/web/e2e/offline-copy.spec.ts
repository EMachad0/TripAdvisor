// The offline copy: the app saves every place and area page by itself once it opens online, so they open with no
// network even if they were never visited, as every screen does, also for one date; the header's cloud says when the
// copy is up to date; one saved photo answers every width; Sync now and Remove work by hand.
// Runs as the guest (the download writes nothing). Automatic updates are off under Playwright unless
// localStorage `atr-offline-auto` is `on`.
// @offline
import { expect, test, type Page } from '@playwright/test';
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
});
