// Bookings have one source of truth: the itinerary leg. Recording a booking once (the ✓ on a Book ahead row, one
// form, one write) must show on every view with no second edit: the row leaves Book ahead, the leg is on the
// Itinerary as Booked with a link to its card, the card says Booked, To do lists it as done and Money counts it.
// And a card called Skip leaves Book ahead by itself, and returns when the call changes back.
//
// Against the e2e data set (packages/migrate/fixtures/e2e): the Harbin hostel stay is 20 → 24 Dec 2026, and the
// card harbin-ice-world (Must, booking required, 3 days ahead) is in Harbin. "Today" is pinned to Sat 12 Dec 2026.
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { FunctionArgs } from 'convex/server';
import { api } from '../src/convex/_generated/api';
import { CONVEX_SITE_URL, convexAs, convexToken, STORAGE } from './support';

const CARD = 'harbin-ice-world';
const CARD_NAME = 'Harbin Ice and Snow World';
const NOW = new Date('2026-12-12T12:00:00+08:00');

/** Better Auth's JWKS route answers 429 under e2e load (a known shared problem): wait out its 10 s window. */
const QUIET_MS = 11_000;

type TripWrite = Omit<FunctionArgs<typeof api.trip.write>, 'clientOpId'>;
interface Doc {
	id: string;
	[k: string]: unknown;
}

async function ownerWrite(request: APIRequestContext, args: TripWrite): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await convexAs(await convexToken(request)).mutation(api.trip.write, {
				...args,
				clientOpId: randomUUID(),
			});
			return;
		} catch (error) {
			if (attempt >= 3) throw error;
			await new Promise((r) => setTimeout(r, QUIET_MS));
		}
	}
}

/** trip/legs.json as GET /ops/export returns it (what really landed). */
async function exportedLegs(): Promise<Doc[]> {
	const token = process.env['EXPORT_TOKEN'];
	if (token === undefined) throw new Error('EXPORT_TOKEN missing (apps/web/.env.tokens.local)');
	const res = await fetch(`${CONVEX_SITE_URL}/ops/export`, {
		headers: { Authorization: `Bearer ${token}` },
	});
	expect(res.status).toBe(200);
	const body = (await res.json()) as { files: Record<string, { content: string }> };
	return JSON.parse(body.files['trip/legs.json']?.content ?? '[]') as Doc[];
}

/** The legs this spec made (a ticket leg about the card), so a run always starts and ends without them. */
async function removeBookings(request: APIRequestContext): Promise<void> {
	for (const l of await exportedLegs()) {
		if (l['place'] === CARD) await ownerWrite(request, { col: 'legs', op: 'delete', id: l.id });
	}
}

async function openToday(page: Page): Promise<Locator> {
	await page.clock.setFixedTime(NOW);
	for (let attempt = 1; ; attempt++) {
		await page.goto('/');
		try {
			await expect(page.getByTestId('book-ahead')).toBeVisible({ timeout: 8000 });
			break;
		} catch (error) {
			if (attempt >= 3) throw error;
			await page.waitForTimeout(QUIET_MS);
		}
	}
	return page.getByTestId('book-ahead');
}

const rowOf = (book: Locator, id: string): Locator =>
	book.locator(`[data-testid="book-row"][data-id="${id}"]`);

test.describe('owner @write', () => {
	test.use({ storageState: STORAGE.owner, timezoneId: 'Asia/Shanghai' });

	test.beforeAll(async ({ request }) => {
		await removeBookings(request);
	});
	test.afterAll(async ({ request }) => {
		await removeBookings(request);
	});

	test('every Book ahead row links to what it is about', async ({ page }) => {
		const book = await openToday(page);
		// A card row carries its card; a bed row carries its leg.
		await expect(rowOf(book, CARD)).toHaveAttribute('data-place-id', CARD);
		await expect(rowOf(book, 'stay-harbin')).toHaveAttribute('data-leg-id', 'stay-harbin');
		// The bed row opens that stay on the Itinerary.
		await rowOf(book, 'stay-harbin')
			.getByRole('button', { name: /^No bed in Harbin/ })
			.click();
		await expect(page).toHaveURL(/\/trip\/itinerary#leg-stay-harbin$/);
		await expect(page.locator('[data-leg="stay-harbin"]')).toBeInViewport();
	});

	test('recording a booking once updates Book ahead, the Itinerary, the card, To do and Money', async ({
		page,
	}) => {
		const book = await openToday(page);
		const row = rowOf(book, CARD);
		await expect(row).toBeVisible();

		// The one action: ✓ on the row opens the leg form, already set to Booked and tied to the card.
		await row.getByRole('button', { name: `Record booking: ${CARD_NAME}` }).click();
		const form = page.getByTestId('trip-form');
		await expect(form.getByLabel('Kind')).toHaveValue('ticket');
		await expect(form.getByLabel('Status')).toHaveValue('booked');
		await expect(form.getByLabel('Card (the booked bed, train or ticket)')).toHaveValue(CARD);
		await expect(form.getByLabel('Start date')).toHaveValue('2026-12-20');
		await expect(form.getByLabel('Booked on')).toHaveValue('2026-12-12');
		await form.getByLabel('Start time, local there (leave time for transfers)').fill('10:00');
		await form.getByLabel('Booked with (site or app)').fill('Trip.com');
		await form.getByLabel('Price paid').fill('330');
		await form.getByLabel('Price currency').selectOption('CNY');
		await form.getByLabel('Charged in R$ (empty: a rough conversion)').fill('250');
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('Added')).toBeVisible();

		// One document was written, and it is the whole booking.
		const leg = (await exportedLegs()).find((l) => l['place'] === CARD);
		expect(leg).toMatchObject({
			type: 'ticket',
			status: 'booked',
			title: CARD_NAME,
			start: '2026-12-20T10:00',
			place: CARD,
			bookedOn: '2026-12-12',
			via: 'Trip.com',
			price: 330,
			currency: 'CNY',
			priceBRL: 250,
		});
		expect(leg?.['ref'] ?? '').toBe('');
		const id = leg?.id ?? '';

		// Book ahead: the row is gone, with nothing ticked here.
		await expect(rowOf(book, CARD)).toHaveCount(0);

		// Itinerary: the leg is there, Booked, with what it cost and a link to its card.
		await page.goto(`/trip/itinerary#leg-${id}`);
		const card = page.locator(`[data-leg="${id}"]`);
		await expect(card).toContainText('Booked');
		await expect(card).toContainText('10:00 UTC+8');
		await expect(card.getByTestId('booking-line')).toContainText('¥330');
		await expect(card.getByTestId('booking-line')).toContainText('R$ 250');
		await expect(card.getByTestId('booking-line')).toContainText('Trip.com');

		// The card itself says it is booked, and links back to the leg.
		await card.getByTestId('leg-card-link').click();
		const banner = page.getByTestId('booked-banner');
		await expect(banner).toContainText('Booked');
		await expect(banner).toContainText('Sun 20 Dec');
		await expect(banner).toContainText('10:00 UTC+8');

		// To do: a done task for it.
		await page.goto('/prep/todo');
		await expect(page.locator(`[data-testid="booking-task"][data-leg="${id}"]`)).toContainText(
			`Booked: ${CARD_NAME}`,
		);

		// Money: a paid fixed cost for it.
		await page.goto('/money');
		const cost = page.locator(`[data-testid="fixed-row"][data-leg="${id}"]`);
		await expect(cost).toContainText(CARD_NAME);
		await expect(cost).toContainText('R$ 250');
		await expect(cost).toContainText('Paid');
	});

	// The owner: "Things that are skipped should not appear in Book ahead, and that should be automatic if I
	// change the state on the cards."
	test('a card called Skip leaves Book ahead by itself and returns when the call changes back', async ({
		page,
		request,
	}) => {
		await removeBookings(request);
		const book = await openToday(page);
		await expect(rowOf(book, CARD)).toBeVisible();
		await rowOf(book, CARD)
			.getByRole('button', { name: new RegExp(`^${CARD_NAME}`) })
			.click();
		const call = page.getByRole('group', { name: /call/i }).last();
		try {
			await call.getByRole('button', { name: 'Skip' }).click();
			await expect(call.getByRole('button', { name: 'Skip' })).toHaveAttribute(
				'aria-pressed',
				'true',
			);
			await expect(rowOf(book, CARD)).toHaveCount(0);
			// It stays out after a reload: the list reads the stored call, not this tab's state.
			await page.keyboard.press('Escape');
			const again = await openToday(page);
			await expect(again.getByTestId('book-row').first()).toBeVisible();
			await expect(rowOf(again, CARD)).toHaveCount(0);
		} finally {
			// Back to Must (the fixtures' call), which brings the row back.
			const token = await convexToken(request);
			await convexAs(token).mutation(api.feedback.swipe, {
				round: 'place',
				id: CARD,
				verdict: 'must',
				clientOpId: randomUUID(),
			});
		}
		await expect(rowOf(page.getByTestId('book-ahead'), CARD)).toBeVisible();
	});
});
