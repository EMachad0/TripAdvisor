// Rehearses a deploy on a phone that runs an older build: the old build signs in, saves its offline copy and stays
// open; the server then changes to the new build, on a link of your choice; the app is used, closed, and opened with
// no network. Prints what the traveler gets at each step and fails when a step leaves them without the app.
//
//   ATR_SLOT=1 node apps/web/scripts/upgrade-lab.ts --old build-old --new build-s1 [--modes good,slow,stall,cut,held]
//
// Needs the slot's seeded backend, and two builds of different versions (scripts/build-version.ts). `cut` breaks the
// link in the middle of the new build's install; `held` never lets that install finish, while the pages come from the
// new build and bring the offline copy up to date.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { BadNet, type NetMode } from '../e2e/badnet.ts';
import { slot } from '../e2e/slot.ts';

const { values: args } = parseArgs({
	options: {
		old: { type: 'string', default: 'build-old' },
		new: { type: 'string' },
		modes: { type: 'string', default: 'good,slow,trickle,stall,cut,held' },
	},
});
const S = slot();
const WEB = path.resolve(import.meta.dirname, '..');
const ORIGIN = `http://localhost:${String(S.appPort)}`;
const say = (line: string): void => {
	process.stdout.write(`${line}\n`);
};
for (const name of [S.accountsFile, S.tokensFile]) process.loadEnvFile(path.join(WEB, name));

const app = new BadNet({ port: S.appPort + 1000, target: S.appPort });
const convex = new BadNet({ port: S.convexPort + 1000, target: S.convexPort });
await app.listen();
await convex.listen();
const link = (mode: NetMode): void => {
	app.set(mode);
	convex.set(mode);
};

let server: ChildProcess | null = null;
async function stop(): Promise<void> {
	const running = server;
	server = null;
	if (running?.exitCode !== null) return;
	const gone = new Promise((r) => running.once('exit', r));
	running.kill('SIGKILL');
	await gone;
}
async function serve(build: string): Promise<void> {
	await stop();
	if (
		await fetch(`${ORIGIN}/login`)
			.then(() => true)
			.catch(() => false)
	)
		throw new Error(`something else answers on ${ORIGIN}`);
	server = spawn('node', [build], {
		cwd: WEB,
		stdio: 'ignore',
		env: {
			...process.env,
			PORT: String(S.appPort),
			HOST: '127.0.0.1',
			ORIGIN,
			PUBLIC_CONVEX_URL: `http://127.0.0.1:${String(S.convexPort)}`,
			PUBLIC_CONVEX_SITE_URL: `http://127.0.0.1:${String(S.convexSitePort)}`,
			PUBLIC_SITE_URL: ORIGIN,
			ATR_ROOT: path.resolve(WEB, '../../packages/migrate/fixtures/e2e/content'),
			ATR_CONTENT_FIXTURES: '1',
		},
	});
	for (let i = 0; i < 100; i++) {
		if (
			await fetch(`${ORIGIN}/login`)
				.then((r) => r.ok)
				.catch(() => false)
		)
			return;
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`${build} did not start`);
}

const launch = (profile: string): Promise<BrowserContext> =>
	chromium.launchPersistentContext(profile, {
		viewport: { width: 393, height: 830 },
		args: [
			`--host-resolver-rules=MAP localhost:${String(S.appPort)} 127.0.0.1:${String(S.appPort + 1000)},MAP 127.0.0.1:${String(S.convexPort)} 127.0.0.1:${String(S.convexPort + 1000)}`,
		],
	});
const nav = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
/** What the device holds: builds, saved app pages of old builds, saved content. */
const device = (page: Page): Promise<string> =>
	page.evaluate(async () => {
		const names = await caches.keys();
		let leftovers = 0;
		for (const name of ['pages', 'offline'].filter((n) => names.includes(n)))
			for (const req of await (await caches.open(name)).keys()) {
				const p = new URL(req.url).pathname;
				if (p.endsWith('__data.json') || /^\/(trip|places|money|prep|decide|today)?(\/|$)/.test(p))
					leftovers++;
			}
		const dbs = (await indexedDB.databases()).map((d) => d.name).join(',');
		const reg = await navigator.serviceWorker.getRegistration();
		const worker = `active ${String(reg?.active?.state)}, waiting ${String(reg?.waiting?.state)}, installing ${String(reg?.installing?.state)}`;
		return `${names.filter((n) => n.startsWith('precache')).join(' ')} | old app pages ${String(leftovers)} | ${dbs} | ${worker}`;
	});
/** Waits until the offline copy is complete and of another build than `not`; returns its build. */
async function copied(page: Page, not: string | null): Promise<string> {
	for (let i = 0; i < 120; i++) {
		const build = await page
			.evaluate(async () => {
				const res = await caches.match('/__offline/meta.json', { cacheName: 'offline' });
				const meta = (await res?.json()) as { version: string; complete: boolean } | undefined;
				return meta?.complete === true ? meta.version : null;
			})
			.catch(() => null);
		if (build !== null && build !== not) return build;
		await page.waitForTimeout(1000);
	}
	throw new Error(`the offline copy did not finish; ${await device(page)}`);
}
let failures = 0;
async function step(name: string, run: () => Promise<string | undefined>): Promise<void> {
	const t = performance.now();
	try {
		const note = await run();
		say(`  ok    ${name} (${String(Math.round(performance.now() - t))} ms) ${note ?? ''}`);
	} catch (error) {
		failures++;
		say(`  FAIL  ${name}: ${String(error).split('\n')[0] ?? ''}`);
	}
}
async function openApp(page: Page, timeout: number): Promise<void> {
	await page.goto(ORIGIN, { waitUntil: 'commit', timeout });
	await nav(page).waitFor({ timeout });
}
async function tap(page: Page, name: string, timeout: number): Promise<void> {
	await nav(page).getByRole('link', { name }).click({ noWaitAfter: true, timeout });
	await page.getByRole('heading', { level: 1, name }).first().waitFor({ timeout });
}

for (const mode of args.modes.split(',')) {
	say(`${mode}:`);
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atr-upgrade-'));
	link('good');
	await serve(args.old);
	let ctx = await launch(profile);
	let page = ctx.pages()[0] ?? (await ctx.newPage());
	await page.goto(`${ORIGIN}/login`);
	await page.getByLabel('Username').fill(process.env['E2E_OWNER_USERNAME'] ?? '');
	await page.getByLabel('Password', { exact: true }).fill(process.env['E2E_OWNER_PASSWORD'] ?? '');
	await page.getByRole('button', { name: /sign in/i }).click();
	await page.waitForURL(`${ORIGIN}/`);
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload();
	await page.evaluate(() => {
		localStorage.setItem('atr-offline-auto', 'on');
	});
	for (const p of ['/trip/itinerary', '/places', '/money', '/']) await page.goto(ORIGIN + p);
	await nav(page).waitFor();
	const oldCopy = await copied(page, null);
	say(`        old build: ${await device(page)}`);
	const before = await page.evaluate(async () =>
		(await caches.keys()).filter((n) => n.startsWith('precache-')).join(),
	);

	// The deploy, under an open tab; coming back to the app makes the old build look for a new worker.
	await serve(args.new ?? S.buildDir);
	link(mode === 'cut' ? 'slow' : mode === 'held' ? 'good' : (mode as NetMode));
	if (mode === 'held') app.broken = '/app-shell';
	await page.waitForTimeout(5500);
	await page.evaluate(() => {
		window.dispatchEvent(new Event('focus'));
		void navigator.serviceWorker.getRegistration().then((r) => r?.update().catch(() => undefined));
	});
	if (mode === 'cut') {
		await page.waitForTimeout(2500);
		link('offline');
	}
	if (mode === 'good' || mode === 'slow') {
		await step('the new build takes over behind the open tab', async () => {
			// Polled by hand: waitForFunction takes an async predicate's promise for a yes.
			for (let i = 0; i < 180; i++) {
				const done = await page
					.evaluate(async (was) => {
						const fresh = (await caches.keys()).filter(
							(n) => n.startsWith('precache') && !was.includes(n),
						);
						const reg = await navigator.serviceWorker.getRegistration();
						return fresh.length > 0 && reg?.installing === null && reg.waiting === null;
					}, before)
					.catch(() => false); // the tab is loading the page anew
				if (done) return await device(page);
				await page.waitForTimeout(1000);
			}
			throw new Error(await device(page));
		});
		await step('the open tab still changes section, into the new build', async () => {
			// Let the tab hear from its new worker, as a person would before the next tap.
			await page.waitForTimeout(1000);
			await tap(page, 'Money', 60_000);
			// Kit writes the build's version into the page.
			const html = await page.content();
			return `the tab runs ${before.split(',').some((n) => html.includes(n.replace('precache-', ''))) ? 'the old build' : 'the new build'}`;
		});
	} else if (mode === 'held') {
		await step('the new pages bring the copy up to date', async () => {
			// An older build may reload its tab by itself at this very moment, which ends the first try.
			await openApp(page, 30_000).catch(() => openApp(page, 30_000));
			await copied(page, oldCopy);
			return await device(page);
		});
	} else {
		await page.waitForTimeout(8000);
	}
	await ctx.close();
	app.broken = null;

	link('offline');
	ctx = await launch(profile);
	page = ctx.pages()[0] ?? (await ctx.newPage());
	await step('closed and opened with no network', async () => {
		await openApp(page, 15_000);
		return await device(page);
	});
	await step('a section with no network', () => tap(page, 'Places', 15_000).then(() => undefined));
	for (const p of ['/money', '/trip/itinerary', '/prep/todo'])
		await step(`${p} with no network`, async () => {
			await page.goto(ORIGIN + p, { waitUntil: 'commit', timeout: 15_000 });
			await nav(page).waitFor({ timeout: 15_000 });
			return undefined;
		});
	await ctx.close();

	link('good');
	ctx = await launch(profile);
	page = ctx.pages()[0] ?? (await ctx.newPage());
	await step('opened on a good link again', () => openApp(page, 30_000).then(() => undefined));
	await step('ends on the new build, with nothing left of the old pages', async () => {
		for (let i = 0; i < 60; i++) {
			const now = await device(page);
			if (now.includes('old app pages 0') && now.includes('atr-content')) return now;
			await page.waitForTimeout(1000);
		}
		throw new Error(await device(page));
	});
	await step('and sections open', () => tap(page, 'Money', 15_000).then(() => undefined));
	await ctx.close();
	fs.rmSync(profile, { recursive: true, force: true });
}
await stop();
await app.close();
await convex.close();
process.exit(failures === 0 ? 0 : 1);
