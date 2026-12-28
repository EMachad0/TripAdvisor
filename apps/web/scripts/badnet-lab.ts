// How the built app feels on a bad link, in numbers. Signs in and saves the offline copy on a good link, then measures
// each thing a traveler does (open the app, tap between sections, come back to the app, open a place) with the link
// good, slow, trickling, stalled and offline (e2e/badnet.ts). Prints a table; `--json <file>` also writes it.
//
//   ATR_SLOT=8 scripts/convex-local.sh e2e-backend          # a seeded backend, in another shell
//   ATR_SLOT=8 node apps/web/build-s8                       # the built app on the slot's port (see playwright.config.ts)
//   ATR_SLOT=8 node apps/web/scripts/badnet-lab.ts [--modes slow,stall] [--no-copy] [--json out.json] [--shots dir]
//
//   --copying        only: taps on a slow link while the first automatic copy is running
//                    (with --no-copy: the same taps with no copy running, to compare)
//   --change <root>  only: requests and bytes to a complete copy, then after one card of that content root changes
//                    (a scratch copy of the content that the server reads; the card's `why` gets one more word)
//   --rtt, --rate    what `slow` means here: round trip in ms and bytes per second (400 and 30000)
//   --copy-link slow the link of the first full copy (good)
//
// The browser reaches the app and Convex through the proxies (Chromium's --host-resolver-rules); the app's own
// calls to Convex stay direct, as on the VPS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { BadNet, type NetMode } from '../e2e/badnet.ts';
import { slot } from '../e2e/slot.ts';

const { values: args } = parseArgs({
	options: {
		modes: { type: 'string', default: 'good,slow,trickle,stall,offline' },
		'no-copy': { type: 'boolean', default: false },
		json: { type: 'string' },
		shots: { type: 'string' },
		copying: { type: 'boolean', default: false },
		change: { type: 'string' },
		rtt: { type: 'string', default: '400' },
		rate: { type: 'string', default: '30000' },
		'copy-link': { type: 'string', default: 'good' },
		limit: { type: 'string', default: '45000' },
	},
});
const LIMIT = Number(args.limit);
const say = (...parts: unknown[]): void => {
	process.stdout.write(
		`${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`,
	);
};
const S = slot();
const ORIGIN = `http://localhost:${String(S.appPort)}`;
const APP_PROXY = S.appPort + 1000;
const CONVEX_PROXY = S.convexPort + 1000;

const link = { rttMs: Number(args.rtt), bytesPerSec: Number(args.rate) };
const app = new BadNet({ port: APP_PROXY, target: S.appPort, ...link });
const convex = new BadNet({ port: CONVEX_PROXY, target: S.convexPort, ...link });
await app.listen();
await convex.listen();
const setMode = (m: NetMode): void => {
	app.set(m);
	convex.set(m);
};

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atr-badnet-'));
const launch = (): Promise<BrowserContext> =>
	chromium.launchPersistentContext(profile, {
		viewport: { width: 393, height: 830 },
		...(args.copying ? { deviceScaleFactor: 2.625 } : {}),
		args: [
			`--host-resolver-rules=MAP localhost:${String(S.appPort)} 127.0.0.1:${String(APP_PROXY)},MAP 127.0.0.1:${String(S.convexPort)} 127.0.0.1:${String(CONVEX_PROXY)}`,
		],
	});

interface Row {
	mode: NetMode;
	what: string;
	ms: number | null;
	note: string;
	kb: number;
}
const rows: Row[] = [];
const shot = async (page: Page, name: string): Promise<void> => {
	if (args.shots === undefined) return;
	fs.mkdirSync(args.shots, { recursive: true });
	await page
		.screenshot({ path: path.join(args.shots, `${name}.png`), timeout: 5000 })
		.catch(() => undefined);
};

/** Time until `done` resolves, or null after LIMIT. */
async function timed(done: () => Promise<unknown>): Promise<number | null> {
	const t = performance.now();
	const ok = await Promise.race([
		done().then(
			() => true,
			() => false,
		),
		new Promise<false>((r) => {
			setTimeout(() => {
				r(false);
			}, LIMIT);
		}),
	]);
	return ok ? Math.round(performance.now() - t) : null;
}
const h1 = (page: Page, name: RegExp): Promise<void> =>
	page.getByRole('heading', { level: 1, name }).first().waitFor({ timeout: LIMIT });

// ---- once, on a good link: sign in, let the worker install, save the copy
let ctx = await launch();
{
	const page = ctx.pages()[0] ?? (await ctx.newPage());
	process.loadEnvFile(new URL(`../${S.accountsFile}`, import.meta.url));
	const username = process.env['E2E_OWNER_USERNAME'] ?? '';
	const password = process.env['E2E_OWNER_PASSWORD'] ?? '';
	await page.goto(`${ORIGIN}/login`);
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: /sign in/i }).click();
	await page.waitForURL(`${ORIGIN}/`).catch(async (error: unknown) => {
		await shot(page, 'sign-in-failed');
		say(
			page.url(),
			await page
				.locator('main')
				.innerText()
				.catch(() => ''),
		);
		throw error;
	});
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload();
	for (const p of ['/trip/itinerary', '/places', '/money']) await page.goto(ORIGIN + p);
	if (!args['no-copy'] && !args.copying) {
		await page.goto(`${ORIGIN}/prep/offline`);
		app.resetCounters();
		setMode(args['copy-link'] as NetMode);
		const t = performance.now();
		await page.getByRole('button', { name: 'Sync now' }).first().click();
		// Polled by hand: waitForFunction takes an async predicate's promise for a yes.
		for (;;) {
			// Finished, even if a few maps could not be drawn (the lab server has no tiles).
			const finished = await page.evaluate(
				async () =>
					(await (await caches.open('offline')).match('/__offline/meta.json')) !== undefined,
			);
			if (finished) break;
			if (performance.now() - t > 900_000) throw new Error('the offline copy did not finish');
			await page.waitForTimeout(1000);
		}
		setMode('good');
		say(
			'copy record:',
			await page.evaluate(async () => {
				const m = (await (
					await (await caches.open('offline')).match('/__offline/meta.json')
				)?.json()) as Record<string, unknown>;
				return {
					...m,
					pages: (m['pages'] as string[]).length,
					entries: (await (await caches.open('offline')).keys()).length,
				};
			}),
		);
		say(
			`copy saved in ${String(Math.round((performance.now() - t) / 1000))} s, ${String(Math.round(app.bytesDown / 1e6))} MB`,
		);
		say(
			'storage used:',
			await page.evaluate(async () => (await navigator.storage.estimate()).usage),
		);
	}
}
await ctx.close();
{
	const dir = path.join(profile, 'Default', 'Cache');
	const bytes = fs
		.globSync('**/*', { cwd: dir, withFileTypes: true })
		.filter((e) => e.isFile())
		.reduce((sum, e) => sum + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
	say(`the browser's own HTTP cache: ${String(Math.round(bytes / 1e6))} MB on disk`);
}

/** Open the app with automatic copies on, and count the requests of the copy. */
async function withCopy(): Promise<{ page: Page; asked: () => number; reset: () => void }> {
	ctx = await launch();
	await ctx.addInitScript((on) => {
		localStorage.setItem('atr-offline-auto', on ? 'on' : 'off');
	}, !args['no-copy']);
	let n = 0;
	ctx.on('request', (r) => {
		if (r.url().endsWith('/api/offline') || r.headers()['x-atr-offline'] !== undefined) n++;
	});
	const page = ctx.pages()[0] ?? (await ctx.newPage());
	return {
		page,
		asked: () => n,
		reset: () => {
			n = 0;
		},
	};
}
const untilStatus = (page: Page, status: string, timeout: number): Promise<void> =>
	page.locator(`[data-testid="offline-indicator"][data-status="${status}"]`).waitFor({ timeout });

/** The content version of a complete copy, or null. */
const copiedContent = (page: Page): Promise<string | null> =>
	page.evaluate(async () => {
		const res = await caches.match('/__offline/meta.json');
		const meta = (await res?.json()) as { complete: boolean; content: string } | undefined;
		return meta?.complete === true ? meta.content : null;
	});

if (args.change !== undefined) {
	setMode('good');
	const { page, asked, reset } = await withCopy();
	await page.goto(ORIGIN);
	await untilStatus(page, 'synced', 60_000);
	await page.waitForTimeout(8000);
	const card = fs
		.globSync('places/**/place.yaml', { cwd: args.change })
		.sort()
		.map((f) => path.join(args.change ?? '', f))[40];
	if (card === undefined) throw new Error('no card to change');
	const text = fs.readFileSync(card, 'utf8');
	fs.writeFileSync(card, text.replace(/^(why: *["']?)/m, '$1Really. '));
	const before = await copiedContent(page);
	reset();
	app.resetCounters();
	const t = performance.now();
	try {
		await page.waitForTimeout(6000);
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		while ([before, null].includes(await copiedContent(page))) await page.waitForTimeout(100);
		await untilStatus(page, 'synced', 600_000);
		say(
			`one card changed: ${String(asked())} requests of the copy, ${String(Math.round(app.bytesDown / 1024))} KB in all, synced after ${String(Math.round((performance.now() - t) / 1000))} s`,
		);
	} finally {
		fs.writeFileSync(card, text);
	}
	await ctx.close();
}

if (args.copying) {
	setMode('good');
	const { page, asked } = await withCopy();
	await page.goto(ORIGIN);
	await page.getByRole('navigation', { name: 'Sections' }).waitFor();
	setMode('slow');
	if (!args['no-copy']) await untilStatus(page, 'saving', 60_000);
	await page.waitForTimeout(8000);
	const times: Record<string, (number | null)[]> = {};
	const note = (what: string, ms: number | null): void => {
		(times[what] ??= []).push(ms);
	};
	const { pages } = (await (await page.request.get(`${ORIGIN}/api/offline`)).json()) as {
		pages: string[];
	};
	const cards = pages.filter((p) => p.startsWith('/place/') && !p.includes('?')).reverse();
	for (let i = 0; i < 12; i++) {
		await page.goto(`${ORIGIN}/money`);
		note(
			'tap a section',
			await timed(async () => {
				await page.getByRole('link', { name: 'Prep' }).first().click({ noWaitAfter: true });
				await h1(page, /./);
			}),
		);
		// Reading a screen that asks for nothing: the copy carries on.
		await page.waitForTimeout(12_000);
		// A card the copy has not come to yet; opened by itself, so that nothing else loads beside it.
		const card = await page.evaluate(async (urls) => {
			for (const u of urls) {
				const saved = [await caches.match(u), await caches.match(`${u}?embed=1`)];
				if (saved.every((r) => r === undefined)) return u;
			}
			return null;
		}, cards);
		if (card === null) break;
		const t = performance.now();
		note(
			'open a card that is not saved',
			await timed(async () => {
				await page.goto(ORIGIN + card, { waitUntil: 'commit', timeout: LIMIT });
				await page.locator('h1').first().waitFor({ timeout: LIMIT });
			}),
		);
		if ((await page.locator('.hero__img img').count()) === 0) continue;
		const photo = await timed(() =>
			page.locator('.hero__img img.is-loaded').first().waitFor({ timeout: LIMIT }),
		);
		note('  until its large photo', photo === null ? null : Math.round(performance.now() - t));
	}
	for (const [what, ms] of Object.entries(times)) {
		const sorted = ms.map((v) => v ?? Infinity).sort((a, b) => a - b);
		say(
			`${what.padEnd(34)} median ${String(sorted[sorted.length >> 1])} ms  ${JSON.stringify(ms)}`,
		);
	}
	say(`${String(asked())} requests of the copy meanwhile`);
	await ctx.close();
}
const ONLY = args.copying || args.change !== undefined;

for (const mode of ONLY ? [] : (args.modes.split(',') as NetMode[])) {
	const add = (what: string, ms: number | null, note = ''): void => {
		const kb = Math.round((app.bytesDown + convex.bytesDown) / 1024);
		rows.push({ mode, what, ms, note, kb });
		say(
			`${mode.padEnd(8)} ${what.padEnd(34)} ${(ms === null ? `>${String(LIMIT / 1000)}s` : `${String(ms)} ms`).padStart(9)}  ${String(kb).padStart(6)} KB  ${note}`,
		);
		app.resetCounters();
		convex.resetCounters();
	};
	// 1. Open the app from the icon, on this link, with a fresh browser process.
	setMode(mode);
	app.resetCounters();
	convex.resetCounters();
	ctx = await launch();
	let page = ctx.pages()[0] ?? (await ctx.newPage());
	const cold = await timed(async () => {
		void page.goto(ORIGIN, { timeout: LIMIT, waitUntil: 'commit' }).catch(() => undefined);
		await page.getByRole('navigation', { name: 'Sections' }).waitFor({ timeout: LIMIT });
	});
	add('open: something on screen', cold);
	await shot(page, `${mode}-open`);
	const usable = await timed(async () => {
		// The first tap that works: retry until the section changes.
		for (;;) {
			await page
				.getByRole('link', { name: 'Money' })
				.first()
				.click({ timeout: LIMIT, noWaitAfter: true });
			if (
				await h1(page, /^money/i).then(
					() => true,
					() => false,
				)
			)
				return;
		}
	});
	add('open: first tap answers', usable);
	await ctx.close();

	// 2. The app is open and fine, then the link turns bad; come back to it and tap around.
	setMode('good');
	ctx = await launch();
	page = ctx.pages()[0] ?? (await ctx.newPage());
	await page.goto(ORIGIN);
	await page.getByRole('navigation', { name: 'Sections' }).waitFor();
	await page.waitForTimeout(6000);
	setMode(mode);
	app.resetCounters();
	convex.resetCounters();
	await page.evaluate(() => ((window as unknown as { alive: boolean }).alive = true));
	const reloaded = async (): Promise<string> =>
		(await page
			.evaluate(() => (window as unknown as { alive?: boolean }).alive === true)
			.catch(() => false))
			? ''
			: 'the page reloaded itself';
	const tap = (name: string, heading: RegExp): Promise<number | null> =>
		timed(async () => {
			await page.getByRole('link', { name }).first().click({ timeout: LIMIT, noWaitAfter: true });
			await h1(page, heading);
		});
	add('tap a section', await tap('Places', /places/i), await reloaded());
	await page.evaluate(() => {
		(window as unknown as { alive: boolean }).alive = true;
		window.dispatchEvent(new Event('focus'));
	});
	await page.waitForTimeout(300);
	add('come back, tap a section', await tap('Money', /^money/i), await reloaded());
	await shot(page, `${mode}-after-return`);
	await page.waitForTimeout(12_000);
	add('12 s after coming back', 0, `${await reloaded()} at ${new URL(page.url()).pathname}`);
	await shot(page, `${mode}-12s-later`);

	// 3. Open a place card.
	await tap('Places', /places/i);
	const card = await timed(async () => {
		await page.locator('[data-place-open]').first().click({ timeout: LIMIT, noWaitAfter: true });
		await page.locator('[data-sheet]').waitFor({ timeout: LIMIT });
		await page.locator('[data-sheet-loading]').waitFor({ state: 'detached', timeout: LIMIT });
	});
	add('open a place card', card);
	await shot(page, `${mode}-card`);
	await ctx.close();
}
if (args.json !== undefined) fs.writeFileSync(args.json, JSON.stringify(rows, null, '\t'));
await app.close();
await convex.close();
fs.rmSync(profile, { recursive: true, force: true });
process.exit(0);
