import { describe, expect, test } from 'vitest';
import { formatBytes, planDownload } from './plan';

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
		expect(plan.stale.sort()).toEqual(['/media/old-place/gone.webp', '/place/old-place']);
	});

	test('a photo listed twice is fetched once', () => {
		const plan = planDownload(
			{ pages: [], files: ['/media/a/x-1280.webp', '/media/a/x-640.webp'] },
			new Set(),
		);
		expect(plan.fetch.map((i) => i.url)).toEqual(['/media/a/x-1280.webp']);
	});
});

test('formatBytes', () => {
	expect(formatBytes(240_400_000)).toBe('240 MB');
	expect(formatBytes(1_230_000_000)).toBe('1.2 GB');
	expect(formatBytes(800_000)).toBe('800 kB');
	expect(formatBytes(10)).toBe('1 kB');
});
