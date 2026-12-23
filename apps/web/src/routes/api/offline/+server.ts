// GET /api/offline: the list of what the offline copy saves (#lib/server/offline.ts), for members. The app sends the ETag
// of the list its copy was made from and gets an empty 304 while nothing changed. /api is outside the service worker.
import { encodingFor } from '#lib/server/content-sections.js';
import { memberOf, refusal } from '#lib/server/member.js';
import { offlineList } from '#lib/server/offline-list.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const member = await memberOf(event);
	if (member.kind !== 'in') return refusal(member.kind);
	const { etag, body } = await offlineList();
	const headers = { etag, 'cache-control': 'private, no-store', vary: 'accept-encoding' };
	if (event.request.headers.get('if-none-match') === etag)
		return new Response(null, { status: 304, headers });
	const encoding = encodingFor(event.request.headers.get('accept-encoding'));
	return new Response(new Uint8Array(await body(encoding)), {
		headers: {
			...headers,
			'content-type': 'application/json',
			...(encoding === 'identity' ? {} : { 'content-encoding': encoding }),
		},
	});
};
