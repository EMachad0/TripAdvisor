// The installable app: the web app manifest and its icons open without a sign-in (the browser fetches them with no
// cookies) and carry what Chromium asks of an installable site, every kind of page links the manifest, and a launch
// from the manifest's start_url ends in the app after signing in. Chromium's own verdict is not asked here: the
// headless shell Playwright runs reports no install blockers for any page (Page.getInstallabilityErrors).
import { expect, test, type Page } from '@playwright/test';
import { clientIp, credentials, STORAGE } from './support';

interface Manifest {
	start_url: string;
	scope: string;
	display: string;
	icons: { src: string; sizes: string; type: string; purpose: string }[];
}

/** The manifest the page links (the browser offers "Install" only on a page that links one). */
const linkedManifest = (page: Page): Promise<string | null> =>
	page.locator('link[rel="manifest"]').getAttribute('href');

test.describe('signed out', () => {
	test('the manifest and its icons need no sign-in', async ({ request }) => {
		const response = await request.get('/manifest.webmanifest', { maxRedirects: 0 });
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('application/manifest+json');
		const manifest = (await response.json()) as Manifest;
		expect(manifest.display).toBe('standalone');
		expect(manifest.scope).toBe('/');
		for (const size of ['192x192', '512x512']) {
			for (const purpose of ['any', 'maskable']) {
				const icon = manifest.icons.find((i) => i.sizes === size && i.purpose === purpose);
				expect(icon, `${purpose} ${size}`).toBeDefined();
			}
		}
		for (const icon of manifest.icons) {
			const image = await request.get(icon.src, { maxRedirects: 0 });
			expect(image.status(), icon.src).toBe(200);
			expect(image.headers()['content-type'], icon.src).toBe(icon.type);
		}
	});

	test('the sign-in page links the manifest, and a launch ends in the app after signing in', async ({
		page,
		request,
	}, testInfo) => {
		const manifest = (await (await request.get('/manifest.webmanifest')).json()) as Manifest;
		await page.setExtraHTTPHeaders({ 'x-forwarded-for': clientIp(testInfo.project.name, 7) });
		await page.goto(manifest.start_url);
		await expect(page.getByLabel('Username')).toBeVisible();
		expect(await linkedManifest(page)).toBe('/manifest.webmanifest');

		const { username, password } = credentials('guest');
		await page.getByLabel('Username').fill(username);
		await page.getByLabel('Password').fill(password);
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		expect(new URL(page.url()).pathname).toBe(manifest.start_url);
	});
});

test.describe('signed in', () => {
	test.use({ storageState: STORAGE.guest });

	for (const path of ['/decide', '/place/harbin-ice-world']) {
		test(`${path} links the manifest`, async ({ page }) => {
			await page.goto(path);
			expect(await linkedManifest(page)).toBe('/manifest.webmanifest');
		});
	}
});
