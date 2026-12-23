import { describe, expect, test } from 'vitest';
import { formatBytes, keyOf, planDownload, removable, type OfflineManifest } from './plan';

const manifest: OfflineManifest = {
	version: 'v',
	content: 'c',
	pages: ['/place/yu-garden', '/place/bund'],
	files: [
		'/media/yu-garden/pond-1280.webp',
		'/media/yu-garden/bridge-1280.webp',
		'/map/yu-garden.webp',
		'/assets/atr.css',
	],
	tags: {
		'/place/yu-garden': 'y2',
		'/place/bund': 'b1',
		'/map/yu-garden.webp': 'm1',
		'/assets/atr.css': 'a1',
	},
	each: { page: 10, map: 20, photo: 100 },
	bytes: 0,
};
const full = new Map<string, string | null>([
	['/place/yu-garden', 'y2'],
	['/place/bund', 'b1'],
	['/media/yu-garden/pond.webp', null],
	['/media/yu-garden/bridge.webp', null],
	['/map/yu-garden.webp', 'm1'],
	['/assets/atr.css', 'a1'],
]);
const urls = (items: { url: string }[]): string[] => items.map((i) => i.url);

describe('planDownload', () => {
	test('a complete copy has nothing to fetch; one changed card costs its page', () => {
		expect(planDownload(manifest, full)).toMatchObject({ fetch: [], kept: 6, stale: [] });
		const plan = planDownload(manifest, new Map(full).set('/place/yu-garden', 'y1'));
		expect(urls(plan.fetch)).toEqual(['/place/yu-garden']);
	});

	test('a map moves and a style changes with their tag; saved without one, they count as current', () => {
		const old = new Map(full).set('/map/yu-garden.webp', 'm0').set('/assets/atr.css', 'a0');
		expect(urls(planDownload(manifest, old).fetch)).toEqual([
			'/map/yu-garden.webp',
			'/assets/atr.css',
		]);
		expect(planDownload(manifest, new Map(full).set('/map/yu-garden.webp', null)).fetch).toEqual(
			[],
		);
	});

	test('photos wait for Wi-Fi, files asked for lately wait their turn, and the rest is ranked', () => {
		const plan = planDownload(manifest, new Map(), {
			waits: (i) => i.kind === 'photo',
			tooSoon: (i) => i.kind === 'map',
			rank: (i) => (i.key === '/place/bund' ? 0 : 1),
		});
		expect(urls(plan.fetch)).toEqual(['/place/bund', '/place/yu-garden', '/assets/atr.css']);
		expect(plan.waiting).toHaveLength(2);
		expect(urls(plan.missing)).toEqual(['/map/yu-garden.webp']);
	});

	test('without room for all, the first in the queue are fetched and replacements always', () => {
		const plan = planDownload(manifest, new Map([['/place/yu-garden', 'y1']]), { room: 35 });
		expect(urls(plan.fetch)).toEqual([
			'/place/yu-garden',
			'/place/bund',
			'/map/yu-garden.webp',
			'/assets/atr.css',
		]);
		expect(urls(plan.noRoom)).toEqual([
			'/media/yu-garden/pond-1280.webp',
			'/media/yu-garden/bridge-1280.webp',
		]);
	});

	test('what nothing wants any more is stale, the old sheet copies of pages too', () => {
		const old = new Map(full).set('/place/bund?embed=1', null).set('/media/gone/x.webp', null);
		expect(planDownload(manifest, old).stale).toEqual([
			'/place/bund?embed=1',
			'/media/gone/x.webp',
		]);
	});

	test('a photo listed in two widths is fetched once', () => {
		const files = ['/media/a/x-1280.webp', '/media/a/x-640.webp'];
		expect(urls(planDownload({ ...manifest, pages: [], files }, new Map()).fetch)).toEqual([
			'/media/a/x-1280.webp',
		]);
	});
});

test('a stale file stays while its card still waits for a file', () => {
	const stale = ['/media/bund/old.webp', '/media/gone/x.webp', '/area-media/china/old.webp'];
	expect(removable(stale, [{ key: keyOf('/media/bund/new-1280.webp') }])).toEqual([
		'/media/gone/x.webp',
		'/area-media/china/old.webp',
	]);
	expect(removable(stale, [{ key: '/place/bund' }, { key: '/area/shanghai' }])).toEqual([
		'/media/gone/x.webp',
	]);
});

test('formatBytes', () => {
	expect(formatBytes(240_400_000)).toBe('240 MB');
	expect(formatBytes(1_230_000_000)).toBe('1.2 GB');
	expect(formatBytes(800_000)).toBe('800 kB');
	expect(formatBytes(10)).toBe('1 kB');
});
