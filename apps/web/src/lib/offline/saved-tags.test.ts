import { expect, test } from 'vitest';
import { tagOf } from '#lib/server/tag.js';
import { TAG_HEADER } from '../../service-worker/strategy';
import { savedTags, tagged, tagOfBytes } from './saved-tags';

/** The two calls of a Cache that savedTags makes. */
function memoryCache(entries: Record<string, Response>) {
	const kept = new Map(Object.entries(entries));
	const puts: string[] = [];
	return {
		puts,
		match: (key: RequestInfo | URL) => Promise.resolve(kept.get(key as string)?.clone()),
		put: (key: RequestInfo | URL, res: Response) => {
			puts.push(key as string);
			kept.set(key as string, res);
			return Promise.resolve();
		},
	};
}
const page = '<html lang="en">上海 café</html>';

test('the phone and the server give the same bytes the same tag', async () => {
	expect(await tagOfBytes(new TextEncoder().encode(page))).toBe(tagOf(page));
});

test('a page saved before tags is recognised by its bytes, once; a map or photo stays unknown', async () => {
	const cache = memoryCache({
		'/place/a': new Response(page, { headers: { 'x-atr-sw-version': 'v0' } }),
		'/place/b': tagged(page, new Headers(), 'b1'),
		'/map/a.webp': new Response('map'),
		'/media/a/x.webp': new Response('photo'),
	});
	const keys = ['/place/a', '/place/b', '/map/a.webp', '/media/a/x.webp'];
	const read = () => savedTags(cache, keys, (k) => k);
	const expected = new Map([
		['/place/a', tagOf(page)],
		['/place/b', 'b1'],
		['/map/a.webp', null],
		['/media/a/x.webp', null],
	]);
	expect(await read()).toEqual(expected);
	expect(await read()).toEqual(expected);
	expect(cache.puts).toEqual(['/place/a']);
	const kept = await cache.match('/place/a');
	expect(kept?.headers.get(TAG_HEADER)).toBe(tagOf(page));
	expect(await kept?.text()).toBe(page);
});
