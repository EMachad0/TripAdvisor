// GET /embed/place.css and /embed/place.js: the embed glue of the place and area pages (pages.server.ts links them).
// Served by a route, not from static/, so they sit behind the sign-in hook and go out with Cache-Control: no-cache,
// as the old server's /game/* did.
import { EMBED_FILES } from '#lib/server/embed-files.js';
import { tagOf } from '#lib/server/tag.js';
import { notFound } from '../../media/serve.server.js';
import { TAG_HEADER } from '../../../service-worker/strategy.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const file = Object.hasOwn(EMBED_FILES, params.file) ? EMBED_FILES[params.file] : undefined;
	if (file === undefined) return notFound();
	return new Response(file.body, {
		headers: {
			'content-type': file.type,
			'cache-control': 'no-cache',
			[TAG_HEADER]: tagOf(file.body),
		},
	});
};
