// The offline manifest on the e2e content: it covers what the place and area pages load. The app screens are not in it: the
// service worker's shell opens every one of them.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { readContentFiles } from '#lib/server/maps.js';
import { readContent } from '#lib/server/content.js';
import {
	areaPageHtml,
	pageResponse,
	placePageHtml,
	type PageDeps,
} from '../../routes/place/pages.server';
import { isAppPath, offlineKey, sheetHtml, strategyOf } from '../../service-worker/strategy';
import type { PlaceFile } from './platform.js';
import { offlineManifest, photoWidth } from './offline';
import { pageTags } from './offline-list';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const E2E_CONTENT = path.join(ROOT, 'packages/migrate/fixtures/e2e/content');
const ORIGIN = 'https://trip.example';
const ROUTES = path.resolve(import.meta.dirname, '../../routes/(app)');

const source = { root: E2E_CONTENT, includeFixtures: true };
const files = readContentFiles(source);
const { payload } = readContent(source);
// The fixtures carry no photo files: every rendition counts as on disk.
const manifest = offlineManifest(files, payload, 'v1', {
	size: () => 1000,
	styles: new Map([
		['/assets/atr.css', 'css'],
		['/assets/fonts/inter-latin-400-normal.woff2', 'font'],
		['/embed/place.css', 'css'],
		['/embed/place.js', 'js'],
	]),
});
const keys = new Set(
	[...manifest.pages, ...manifest.files].map((u) => offlineKey(new URL(u, ORIGIN))),
);

/** Same-origin URLs a page loads: images (src and every srcset candidate), stylesheets and scripts. */
function loads(html: string): string[] {
	const urls: string[] = [];
	for (const m of html.matchAll(/<img\b[^>]*>/g)) {
		const tag = m[0];
		const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
		if (src !== undefined) urls.push(src);
		const set = /\ssrcset="([^"]+)"/.exec(tag)?.[1];
		if (set !== undefined) urls.push(...set.split(',').map((c) => c.trim().split(/\s+/)[0] ?? ''));
	}
	for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g))
		urls.push(m[1] ?? '');
	for (const m of html.matchAll(/<script\b[^>]*src="([^"]+)"/g)) urls.push(m[1] ?? '');
	return urls.filter((u) => u.startsWith('/') && !u.startsWith('//'));
}

describe('offline manifest', () => {
	const deps: PageDeps = { files, map: () => Promise.resolve(null) };

	test('covers every photo, stylesheet and script of every place and area page, in both forms', async () => {
		const missing = new Set<string>();
		let seen = 0;
		for (const p of files.places) {
			for (const embed of [false, true]) {
				for (const u of loads((await placePageHtml(p.id, embed, deps)) ?? '')) {
					seen++;
					if (!keys.has(offlineKey(new URL(u, ORIGIN)))) missing.add(u);
				}
			}
			expect(keys.has(`/place/${encodeURIComponent(p.id)}`)).toBe(true);
		}
		for (const a of files.areas) {
			for (const u of loads((await areaPageHtml(a.id, true, deps)) ?? '')) {
				seen++;
				if (!keys.has(offlineKey(new URL(u, ORIGIN)))) missing.add(u);
			}
		}
		expect(seen).toBeGreaterThan(20);
		expect([...missing]).toEqual([]);
	});

	test('covers the photos the screens show (covers and area images)', () => {
		const urls: string[] = [];
		for (const p of payload.places) {
			if (p.thumb !== null) urls.push(p.thumb);
			if (p.card.cover !== null)
				urls.push(p.card.cover.src, ...p.card.cover.srcset.map((c) => c.url));
		}
		for (const a of payload.areas)
			if (a.image !== null) urls.push(a.image.src, ...a.image.srcset.map((c) => c.url));
		expect(urls.length).toBeGreaterThan(5);
		expect(urls.filter((u) => !keys.has(offlineKey(new URL(u, ORIGIN))))).toEqual([]);
	});

	test('every app screen opens from the shell, so none is in the copy', () => {
		const screens: string[] = [];
		const walk = (dir: string): void => {
			for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
				const p = path.join(dir, e.name);
				if (e.isDirectory()) walk(p);
				else if (e.name === '+page.svelte')
					screens.push(
						`/${path.relative(ROUTES, dir).split(path.sep).join('/')}`.replace(/\[+\w+\]+/g, 'x'),
					);
			}
		};
		walk(ROUTES);
		expect(screens.length).toBeGreaterThan(20);
		for (const s of screens) {
			const facts = { url: new URL(s, ORIGIN), method: 'GET', mode: 'navigate', range: false };
			expect(strategyOf(facts, ORIGIN, new Set()), s).toBe('shell');
		}
		expect(manifest.pages.filter(isAppPath)).toEqual([]);
	});

	test('maps, route maps, styles and the sheet glue are in, and the size is counted', () => {
		expect(manifest.files).toContain('/embed/place.js');
		expect(manifest.files).toContain('/assets/fonts/inter-latin-400-normal.woff2');
		expect(manifest.files.some((f) => f.startsWith('/route-map/'))).toBe(true);
		expect(manifest.version).toBe('v1');
		expect(manifest.content).toBe(payload.version);
		expect(manifest.bytes).toBeGreaterThan(manifest.pages.length * 1000);
	});
});

describe('page tags', () => {
	const map: PageDeps['map'] = (kind, id) =>
		Promise.resolve({ url: `/${kind}-map/${id}.webp`, width: 1200, height: 720 });
	const changedPages = async (now: typeof files): Promise<string[]> => {
		const [before, after] = [await pageTags(files, map), await pageTags(now, map)];
		return [...after].filter(([url, tag]) => before.get(url) !== tag).map(([url]) => url);
	};
	const HARBIN = 'harbin-ice-world';
	/** The content with one place edited. */
	const edited = (id: string, edit: (p: PlaceFile) => PlaceFile): typeof files => {
		const places = files.places.map((p) => (p.id === id ? edit(p) : p));
		return { ...files, places, byId: new Map(places.map((p) => [p.id, p])) };
	};

	test('the same content gives the same tags', async () => {
		expect(await changedPages(edited(HARBIN, (p) => structuredClone(p)))).toEqual([]);
	});

	test("a card's own text changes its page, and no other card's", async () => {
		const now = edited(HARBIN, (p) => ({ ...p, why: `${p.why ?? ''} Go at dusk.` }));
		const changed = await changedPages(now);
		expect(changed).toContain(`/place/${HARBIN}`);
		// Only a page that prints this card's text may change with it.
		for (const url of changed) if (url.startsWith('/place/')) expect(url).toBe(`/place/${HARBIN}`);
		expect(changed.length).toBeLessThan(3);
	});

	test('a new name changes exactly the pages that print it', async () => {
		const now = edited(HARBIN, (p) => ({ ...p, name: 'Snowtown', short_name: 'Snowtown' }));
		const printing: string[] = [];
		const deps: PageDeps = { files: now, map };
		for (const p of now.places)
			if ((await placePageHtml(p.id, false, deps))?.includes('Snowtown') === true)
				printing.push(`/place/${p.id}`);
		for (const a of now.areas)
			if ((await areaPageHtml(a.id, false, deps))?.includes('Snowtown') === true)
				printing.push(`/area/${a.id}`);
		expect((await changedPages(now)).sort()).toEqual(printing.sort());
		expect(printing).toContain('/area/harbin');
		expect(printing.length).toBeLessThan(files.places.length / 2);
	});

	test('a new card changes its own page and the pages that list it', async () => {
		const model = files.byId.get(HARBIN);
		if (model === undefined) throw new Error('no such card');
		const places = [...files.places, { ...model, id: 'new-card', name: 'Zhaolin lanterns' }];
		const now = { ...files, places, byId: new Map(places.map((p) => [p.id, p])) };
		const changed = await changedPages(now);
		expect(changed).toContain('/place/new-card');
		expect(changed.length).toBeLessThan(5);
	});

	test('an answer changes the page it is about', async () => {
		const answers = files.answers.filter((a) => a.target.kind === 'place').slice(1);
		const gone = files.answers.find((a) => a.target.kind === 'place')?.target.id ?? '';
		const rest = files.answers.filter((a) => a.target.kind !== 'place');
		expect(await changedPages({ ...files, answers: [...answers, ...rest] })).toEqual([
			`/place/${gone}`,
		]);
	});

	test('the tag on a page the server sends is the one on the list', async () => {
		const tag = (await pageTags(files, map)).get(`/place/${HARBIN}`);
		const html = await placePageHtml(HARBIN, false, { files, map });
		expect(pageResponse('place', html, 'gzip, br').headers.get('x-atr-tag')).toBe(tag);
	});

	test("the worker's sheet form of every page is the one the server sends", async () => {
		const deps: PageDeps = { files, map };
		for (const { id } of files.places)
			expect(sheetHtml((await placePageHtml(id, false, deps)) ?? ''), id).toBe(
				await placePageHtml(id, true, deps),
			);
		for (const { id } of files.areas)
			expect(sheetHtml((await areaPageHtml(id, false, deps)) ?? ''), id).toBe(
				await areaPageHtml(id, true, deps),
			);
	});
});

describe('photoWidth', () => {
	const all = () => true;
	test('the rendition the pages put in src, else the largest on disk', () => {
		expect(photoWidth({ widths: [640, 1280, 2048] }, all)).toBe(1280);
		expect(photoWidth({ widths: [640, 900] }, all)).toBe(900);
		expect(photoWidth({ widths: [2048, 640] }, all)).toBe(2048);
		expect(photoWidth({}, all)).toBe(1280);
		expect(photoWidth({ widths: [640, 1280, 2048] }, (w) => w !== 1280)).toBe(2048);
		expect(photoWidth({ widths: [640, 1280] }, () => false)).toBeNull();
	});
});
