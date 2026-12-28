import { describe, expect, test } from 'vitest';
import {
	cacheable,
	goodLink,
	isLeftover,
	OFFLINE_FORMAT,
	offlineHtml,
	offlineKey,
	precachesToKeep,
	readRecord,
	refreshAfterMs,
	requestedWidth,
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

const u = (p: string) => new URL(p, ORIGIN);

describe('strategyOf', () => {
	test('never handles auth, sign-in, sign-out, health, ops or the deploy check', () => {
		for (const p of [
			'/api/auth/convex/token',
			'/api/content',
			'/api/content/places/0123456789abcdef',
			'/api/session',
			'/login',
			'/login/__data.json',
			'/logout',
			'/healthz',
			'/healthz?deep=1',
			'/ops/export',
			'/_app/version.json',
		]) {
			expect(of(p, { mode: 'navigate' }), p).toBe('skip');
			expect(of(p), p).toBe('skip');
		}
	});
	test('leaves the city map tiles to the browser cache (they would flood the runtime cache)', () => {
		expect(of('/tiles/14/13700/6700.png')).toBe('skip');
		expect(of('/tilesx/1.png')).toBe('file');
	});
	test('skips writes, other origins, range requests and pages it does not know', () => {
		expect(of('/trip', { method: 'POST', mode: 'navigate' })).toBe('skip');
		expect(strategyOf(req('/x'), 'https://other.example', PRECACHED)).toBe('skip');
		expect(of('/media/a/clip.mp4', { range: true })).toBe('skip');
		expect(of('/loginx', { mode: 'navigate' })).toBe('skip');
		expect(of('/todayx', { mode: 'navigate' })).toBe('skip');
	});
	test('precache first for this build, any cache for older hashed files', () => {
		expect(of('/_app/immutable/entry/start.abc.js')).toBe('precache');
		expect(of('/embed/place.css')).toBe('precache');
		expect(of('/_app/immutable/nodes/3.old.js')).toBe('immutable');
	});
	test('every app screen is the shell, whatever its date, city or query', () => {
		for (const p of ['/', '/today/2027-01-30', '/trip', '/places?q=tea', '/places/answers/esim'])
			expect(of(p, { mode: 'navigate' }), p).toBe('shell');
	});
	test('the data requests of a build from before the shell are refused, so that tab reloads', () => {
		expect(of('/__data.json?x-sveltekit-invalidated=01')).toBe('gone');
		expect(of('/trip/itinerary/__data.json?x-sveltekit-invalidated=01')).toBe('gone');
	});
	test('place and area pages, also in the sheet; photos, maps and styles', () => {
		expect(of('/place/x', { mode: 'navigate' })).toBe('page');
		expect(of('/place/x?embed=1', { mode: 'navigate' })).toBe('page');
		expect(of('/area/x')).toBe('page');
		for (const p of ['/media/yu-garden/1.webp', '/map/yu-garden.webp', '/area-map/x.webp'])
			expect(of(p), p).toBe('file');
		expect(of('/media/yu-garden/1.webp', { mode: 'navigate' })).toBe('file');
	});
	test("the download's own requests go straight to the network", () => {
		expect(of('/media/yu-garden/pond-1280.webp', { bypass: true })).toBe('skip');
		expect(of('/place/x', { bypass: true })).toBe('skip');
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
});

test('what a build before the shell left behind: app screens and data, not cards or files', () => {
	for (const p of ['/', '/money', '/today/2027-01-30', '/trip/itinerary/__data.json?x=1'])
		expect(isLeftover(u(p)), p).toBe(true);
	for (const p of ['/place/x', '/area/x?embed=1', '/map/x.webp', '/__offline/meta.json'])
		expect(isLeftover(u(p)), p).toBe(false);
});

test('the page for what is not saved offers another try and the way back into the app', () => {
	const html = offlineHtml();
	expect(html).toContain('You are offline');
	expect(html).toContain('Try again');
	expect(html).toContain('href="/"');
});

describe('saved files', () => {
	test('one key per photo whatever the width and per page whatever the query', () => {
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
		expect(offlineKey(u('/place/yu-garden?embed=1'))).toBe('/place/yu-garden');
		expect(offlineKey(u('/area/shanghai?embed=1&x=1'))).toBe('/area/shanghai');
		expect(offlineKey(u('/place/yu-garden'))).toBe('/place/yu-garden');
		expect(offlineKey(u('/places/answers?embed=1'))).toBe('/places/answers');
	});

	test('the width a photo asks for', () => {
		expect(requestedWidth(u('/media/yu-garden/pond-2048.webp'))).toBe(2048);
		expect(requestedWidth(u('/area-media/china/bund-640.webp'))).toBe(640);
		expect(requestedWidth(u('/map/yu-garden.webp'))).toBeNull();
		expect(requestedWidth(u('/assets/fonts/inter-latin-400-normal.woff2'))).toBeNull();
	});

	test('photos and fonts are never fetched again; styles sooner than maps', () => {
		expect(refreshAfterMs(u('/media/yu-garden/pond-2048.webp'))).toBeNull();
		expect(refreshAfterMs(u('/assets/fonts/inter-latin-400-normal.woff2'))).toBeNull();
		expect(refreshAfterMs(u('/embed/place.css')) ?? 0).toBeLessThan(
			refreshAfterMs(u('/map/yu-garden.webp')) ?? 0,
		);
	});

	test('extras are left out on mobile data, Data Saver and slow links', () => {
		expect(goodLink(undefined)).toBe(true);
		expect(goodLink({ type: 'wifi', effectiveType: '4g' })).toBe(true);
		expect(goodLink({ type: 'cellular', effectiveType: '4g' })).toBe(false);
		expect(goodLink({ effectiveType: '3g' })).toBe(false);
		expect(goodLink({ saveData: true })).toBe(false);
	});
});

describe('the record of the copy', () => {
	const old = { version: 'v', content: 'c', savedAt: '', complete: true, pages: [], saved: 1 };

	test('one without a format is the shape of today, so an upgrade loses nothing', () => {
		expect(readRecord(old)).toEqual(old);
		expect(readRecord({ ...old, format: OFFLINE_FORMAT })).not.toBeNull();
	});

	test('another format is not read', () => {
		expect(readRecord({ ...old, format: OFFLINE_FORMAT + 1 })).toBeNull();
		expect(readRecord('<html>')).toBeNull();
	});
});
