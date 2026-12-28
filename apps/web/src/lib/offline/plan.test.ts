import { describe, expect, test } from 'vitest';
import { formatBytes, isPhoto, planDownload, removable } from './plan';

describe('planDownload', () => {
	const manifest = {
		pages: ['/', '/place/yu-garden', '/place/yu-garden?embed=1'],
		files: [
			'/media/yu-garden/pond-1280.webp',
			'/media/yu-garden/bridge-1280.webp',
			'/map/yu-garden.webp',
			'/route-map/overview.webp',
		],
	};

	test('pages always, files only when missing, and what nothing wants any more', () => {
		const have = new Set([
			'/',
			'/media/yu-garden/pond.webp',
			'/map/yu-garden.webp',
			'/media/old-place/gone.webp',
			'/place/old-place',
			'/__offline/meta.json',
		]);
		const plan = planDownload(manifest, have);
		expect(plan.fetch).toEqual([
			{ url: '/', key: '/', page: true },
			{ url: '/place/yu-garden', key: '/place/yu-garden', page: true },
			{ url: '/place/yu-garden?embed=1', key: '/place/yu-garden?embed=1', page: true },
			{
				url: '/media/yu-garden/bridge-1280.webp',
				key: '/media/yu-garden/bridge.webp',
				page: false,
			},
			{ url: '/route-map/overview.webp', key: '/route-map/overview.webp', page: false },
		]);
		expect(plan.kept).toBe(2);
		expect(plan.waiting).toBe(0);
		expect(plan.stale.sort()).toEqual(['/media/old-place/gone.webp', '/place/old-place']);
	});

	test('unchanged build and content: only missing pages; skipped photos wait and are not stale', () => {
		const have = new Set(['/', '/place/yu-garden', '/media/yu-garden/pond.webp']);
		const plan = planDownload(manifest, have, { refreshPages: false, skip: isPhoto });
		expect(plan.fetch.map((i) => i.url)).toEqual([
			'/place/yu-garden?embed=1',
			'/map/yu-garden.webp',
			'/route-map/overview.webp',
		]);
		expect(plan.kept).toBe(3);
		expect(plan.waiting).toBe(1);
		expect(plan.stale).toEqual([]);
	});

	test('a photo listed twice is fetched once', () => {
		const plan = planDownload(
			{ pages: [], files: ['/media/a/x-1280.webp', '/media/a/x-640.webp'] },
			new Set(),
		);
		expect(plan.fetch.map((i) => i.url)).toEqual(['/media/a/x-1280.webp']);
	});
});

test('app screens an older worker still answers with stay until the new worker is in charge', () => {
	const stale = ['/', '/money', '/trip/itinerary', '/place/gone', '/media/gone/a.webp'];
	expect(removable(stale, false)).toEqual(['/place/gone', '/media/gone/a.webp']);
	expect(removable(stale, true)).toEqual(stale);
});

test('formatBytes', () => {
	expect(formatBytes(240_400_000)).toBe('240 MB');
	expect(formatBytes(1_230_000_000)).toBe('1.2 GB');
	expect(formatBytes(800_000)).toBe('800 kB');
	expect(formatBytes(10)).toBe('1 kB');
});
