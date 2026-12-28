// Trip > So far on the e2e data set (a flight to China, Harbin 20 to 24 Dec, Kyoto & Osaka 10 to 15 Jan): the story
// told from the stays, at set clocks, and the ways into it.
import { expect, test, type Page } from '@playwright/test';
import { STORAGE } from './support';

const open = async (page: Page, at: string): Promise<void> => {
	await page.clock.setFixedTime(new Date(at));
	await page.goto('/trip/so-far');
	await expect(page.locator('[data-testid="so-far"][data-phase]')).toBeVisible();
};

test.describe('owner', () => {
	test.use({ storageState: STORAGE.owner });

	test('during the trip: a chapter per city slept in, the totals and what is next', async ({
		page,
	}) => {
		await open(page, '2026-12-22T12:00:00+08:00');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(/one city in China/);
		await expect(page.getByTestId('lede')).toContainText('Now in Harbin. Next is Chongqing');
		await expect(page.locator('[data-total="days"]')).toContainText('3');
		await expect(page.locator('[data-total="nights"]')).toContainText('2');
		await expect(page.locator('[data-chapter]')).toHaveCount(1);
		await expect(page.locator('[data-chapter]')).toContainText('2 nights so far');
		await expect(page.locator('[data-chapter] [data-step="plane"]')).toHaveCount(1);
		await expect(page.locator('[data-next]')).toContainText('Chongqing');
		// a slice of the strip leads to its chapter; the photo opens the city's page
		await page
			.getByRole('navigation', { name: 'Cities' })
			.getByRole('link', { name: /Chongqing/ })
			.click();
		await expect(page).toHaveURL(/#city-china-chongqing$/);
		await page.getByRole('button', { name: 'About Harbin' }).click();
		await expect(page.locator('iframe[src^="/area/harbin"]')).toBeVisible();
	});

	test('before and after the trip it still tells it', async ({ page }) => {
		await open(page, '2026-12-01T12:00:00Z');
		await expect(page.getByTestId('lede')).toContainText('It starts in Harbin on Sun 20 Dec');
		await expect(page.locator('[data-chapter]')).toHaveCount(0);
		await open(page, '2027-02-15T12:00:00Z');
		await expect(page.locator('[data-chapter]')).toHaveCount(2);
		await expect(page.locator('[data-next]')).toHaveCount(0);
	});

	test('Today and the Trip tabs lead to it', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('link', { name: 'The trip so far, in photos' }).click();
		await expect(page).toHaveURL(/\/trip\/so-far$/);
		await expect(
			page.getByRole('navigation', { name: 'Trip' }).getByRole('link', { name: 'So far' }),
		).toHaveAttribute('aria-current', 'page');
	});
});
