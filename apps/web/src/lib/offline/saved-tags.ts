// Which bytes the offline copy holds: the tag of every saved file. Files saved by a build from before tags have none;
// a page, style or font then gets the hash the server would give the same bytes, so a complete copy from before is
// recognised as current and not fetched again.
import { TAG_HEADER } from '../../service-worker/strategy.ts';
import { kindOf } from './plan.ts';

/** The tag of these bytes (tagOf in #lib/server/tag.ts). */
export async function tagOfBytes(bytes: BufferSource): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
	return [...digest.subarray(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A response with its tag on it. Everything the copy stores goes through here. */
export function tagged(body: BodyInit, from: Headers, tag: string | undefined): Response {
	const headers = new Headers(from);
	if (tag !== undefined && !headers.has(TAG_HEADER)) headers.set(TAG_HEADER, tag);
	return new Response(body, { status: 200, headers });
}

/** Read `keys` of the copy; photos are not looked at (their name says it all). */
export async function savedTags(
	cache: Pick<Cache, 'match' | 'put'>,
	keys: readonly string[],
	urlOf: (key: string) => URL | string,
): Promise<Map<string, string | null>> {
	const out = new Map<string, string | null>();
	const queue: string[] = [];
	for (const key of keys) {
		out.set(key, null);
		// Neither at what builds up to December 2026 kept for the sheet: only the plain page counts.
		if (kindOf(key) !== 'photo' && !key.includes('?')) queue.push(key);
	}
	const next = async (): Promise<void> => {
		for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
			const res = await cache.match(urlOf(key));
			let tag = res?.headers.get(TAG_HEADER) ?? null;
			// The server's map tag comes from the map's place, which the image does not tell.
			if (res !== undefined && tag === null && kindOf(key) !== 'map') {
				const bytes = await res.arrayBuffer();
				tag = await tagOfBytes(bytes);
				// Written down for next time. Failing is fine: the file stays as it is.
				await cache.put(urlOf(key), tagged(bytes, res.headers, tag)).catch(() => undefined);
			}
			out.set(key, tag);
		}
	};
	await Promise.all(Array.from({ length: 8 }, next));
	return out;
}
