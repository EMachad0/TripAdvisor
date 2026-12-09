import { describe, expect, test } from 'vitest';
import {
	cacheable,
	fallbackPath,
	offlineHtml,
	offlineKey,
	precachesToKeep,
	requestedWidth,
	savedPagePaths,
	strategyOf,
	type RequestFacts,
} from './strategy';

const ORIGIN = 'https://trip.example';
const PRECACHED = new Set(['/_app/immutable/entry/start.abc.js', '/embed/place.css']);
const req = (path: string, more: Partial<RequestFacts> = {}): RequestFacts => ({
	url: new URL(path, ORIGIN),
	method: 'GET',
	mode: 'cors',
	range: false,
	...more,
});
const of = (path: string, more: Partial<RequestFacts> = {}) =>
	strategyOf(req(path, more), ORIGIN, PRECACHED);

describe('strategyOf', () => {
	test('never handles auth, sign-in, sign-out, health, ops or the deploy check', () => {
		for (const p of [
			'/api/auth/convex/token',
			'/api/auth/sign-in/username',
			'/login',
			'/login/__data.json',
			'/logout',
			'/healthz',
			'/healthz?deep=1',
			'/ops/export',
			'/_app/version.json',
		]) {
			expect(of(p, { mode: 'navigate' }), p).toBe('skip');
		}
		expect(of('/loginx', { mode: 'navigate' })).toBe('page');
	});
	test('leaves the city map tiles to the browser cache (they would flood the runtime cache)', () => {
		expect(of('/tiles/14/13700/6700.png')).toBe('skip');
		expect(of('/tilesx/1.png')).toBe('runtime');
	});
	test('skips writes, other origins and range requests', () => {
		expect(of('/trip', { method: 'POST', mode: 'navigate' })).toBe('skip');
		expect(strategyOf(req('/x'), 'https://other.example', PRECACHED)).toBe('skip');
		expect(of('/media/a/clip.mp4', { range: true })).toBe('skip');
	});
	test('precache first for this build, any cache for older hashed files', () => {
		expect(of('/_app/immutable/entry/start.abc.js')).toBe('precache');
		expect(of('/embed/place.css')).toBe('precache');
		expect(of('/_app/immutable/nodes/3.old.js')).toBe('immutable');
	});
	test('navigations and __data.json are pages; media, maps and content pages are runtime', () => {
		expect(of('/trip/itinerary', { mode: 'navigate' })).toBe('page');
		expect(of('/trip/itinerary/__data.json?x-sveltekit-invalidated=01')).toBe('page');
		expect(of('/__data.json')).toBe('page');
		for (const p of [
			'/media/yu-garden/1.webp',
			'/map/yu-garden.webp',
			'/area-map/x.webp',
			'/place/x',
		]) {
			expect(of(p), p).toBe('runtime');
		}
	});
});

describe('cacheable', () => {
	const ok = { ok: true, status: 200, redirected: false, type: 'basic' };
	test('only a plain same-origin 200', () => {
		expect(cacheable(ok)).toBe(true);
		expect(cacheable({ ...ok, redirected: true })).toBe(false);
		expect(cacheable({ ...ok, ok: false, status: 503 })).toBe(false);
		expect(cacheable({ ...ok, status: 206 })).toBe(false);
		expect(cacheable({ ...ok, type: 'opaque' })).toBe(false);
	});
});

describe('precachesToKeep', () => {
	test('the current build plus the newest older ones', () => {
		const names = ['pages', 'precache-a', 'precache-b', 'runtime', 'precache-c', 'precache-d'];
		expect(precachesToKeep(names, 'precache-e')).toEqual([
			'precache-c',
			'precache-d',
			'precache-e',
		]);
		expect(precachesToKeep(names, 'precache-d')).toEqual([
			'precache-b',
			'precache-c',
			'precache-d',
		]);
		expect(precachesToKeep([], 'precache-a')).toEqual(['precache-a']);
		expect(precachesToKeep(['precache-a'], 'precache-b', 1)).toEqual(['precache-b']);
	});

	test('the build the offline copy was saved under stays, however old', () => {
		const names = ['precache-a', 'precache-b', 'precache-c', 'precache-d'];
		expect(precachesToKeep(names, 'precache-e', 3, ['precache-a'])).toEqual([
			'precache-a',
			'precache-c',
			'precache-d',
			'precache-e',
		]);
		// already among the newest, or gone: nothing extra
		expect(precachesToKeep(names, 'precache-e', 3, ['precache-d', 'precache-z'])).toEqual([
			'precache-c',
			'precache-d',
			'precache-e',
		]);
	});
});

describe('offline page', () => {
	test('lists saved navigations, not data requests, sorted and escaped', () => {
		const paths = savedPagePaths([
			`${ORIGIN}/trip/itinerary`,
			`${ORIGIN}/trip/itinerary/__data.json?x-sveltekit-invalidated=11`,
			`${ORIGIN}/`,
			`${ORIGIN}/places?q=<b>`,
		]);
		expect(paths).toEqual(['/', '/places?q=%3Cb%3E', '/trip/itinerary']);
		const html = offlineHtml(['/a"b']);
		expect(html).toContain('You are offline');
		expect(html).toContain('href="/a&#34;b"');
		expect(offlineHtml([])).toContain('No pages are saved on this device yet');
	});
});

describe('the offline copy', () => {
	const u = (p: string) => new URL(p, ORIGIN);

	test("the download's own requests go straight to the network", () => {
		expect(of('/media/yu-garden/pond-1280.webp', { bypass: true })).toBe('skip');
		expect(of('/places', { mode: 'navigate', bypass: true })).toBe('skip');
		expect(of('/places', { mode: 'navigate', bypass: false })).toBe('page');
	});

	test('one key per photo whatever the width, and no query except the sheet variant', () => {
		expect(offlineKey(u('/media/yu-garden/pond-640.webp'))).toBe('/media/yu-garden/pond.webp');
		expect(offlineKey(u('/media/yu-garden/pond-2048.webp'))).toBe('/media/yu-garden/pond.webp');
		expect(offlineKey(u('/media/yu-garden/tea-house-2-1280.webp'))).toBe(
			'/media/yu-garden/tea-house-2.webp',
		);
		expect(offlineKey(u('/area-media/china/bund-night-1280.webp'))).toBe(
			'/area-media/china/bund-night.webp',
		);
		expect(offlineKey(u('/route-map/overview.webp?v=3'))).toBe('/route-map/overview.webp');
		expect(offlineKey(u('/map/yu-garden.webp'))).toBe('/map/yu-garden.webp');
		expect(offlineKey(u('/place/yu-garden?embed=1'))).toBe('/place/yu-garden?embed=1');
		expect(offlineKey(u('/area/shanghai?embed=1&x=1'))).toBe('/area/shanghai?embed=1');
		expect(offlineKey(u('/place/yu-garden'))).toBe('/place/yu-garden');
		expect(offlineKey(u('/places/answers?embed=1'))).toBe('/places/answers');
	});

	test('the width a photo asks for', () => {
		expect(requestedWidth(u('/media/yu-garden/pond-2048.webp'))).toBe(2048);
		expect(requestedWidth(u('/area-media/china/bund-640.webp'))).toBe(640);
		expect(requestedWidth(u('/map/yu-garden.webp'))).toBeNull();
		expect(requestedWidth(u('/assets/fonts/inter-latin-400-normal.woff2'))).toBeNull();
	});

	test('a page that is not saved goes to its nearest saved parent, never home', () => {
		const saved = [
			'/',
			'/today',
			'/trip/itinerary',
			'/trip/calendar',
			'/trip/map',
			'/places',
			'/places/answers',
			'/place/yu-garden',
		];
		expect(fallbackPath('/today/2027-01-30', saved)).toBe('/today');
		expect(fallbackPath('/trip', saved)).toBe('/trip/itinerary');
		expect(fallbackPath('/trip/calendar/2027-01-30', saved)).toBe('/trip/calendar');
		expect(fallbackPath('/trip/map/japan/tokyo', saved)).toBe('/trip/map');
		expect(fallbackPath('/places/answers/esim-china', saved)).toBe('/places/answers');
		expect(fallbackPath('/places/shanghai', saved)).toBe('/places');
		expect(fallbackPath('/place/not-saved', saved)).toBeNull();
		expect(fallbackPath('/money', saved)).toBeNull();
	});
});
