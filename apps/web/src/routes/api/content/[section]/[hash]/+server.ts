// GET /api/content/<section>/<hash>: one section of the content model. The hash is in the URL, so the answer never
// changes and may be kept for ever, by this browser only. A hash that is no longer current is a 404: the app then
// asks for the manifest again.
import { isSection } from '#lib/content/sections.js';
import { getContent } from '#lib/server/content.js';
import { encodingFor, sectionsOf } from '#lib/server/content-sections.js';
import { notFound } from '../../../../media/serve.server.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	if (!isSection(params.section)) return notFound();
	const encoding = encodingFor(request.headers.get('accept-encoding'));
	const bytes = sectionsOf(getContent().payload).bytes(params.section, params.hash, encoding);
	if (bytes === null) return notFound();
	const body = await bytes;
	return new Response(new Uint8Array(body), {
		headers: {
			'content-type': 'application/json',
			'content-length': String(body.length),
			'cache-control': 'private, max-age=31536000, immutable',
			vary: 'accept-encoding',
			...(encoding === 'identity' ? {} : { 'content-encoding': encoding }),
		},
	});
};
