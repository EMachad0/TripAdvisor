// GET /api/content: which content is current (a version and one hash per section), a few hundred bytes. The app asks
// on every start and return, and fetches only the sections whose hash it does not have (#lib/content/store.svelte.ts).
// Signed out: 401 from hooks.server.ts.
import { getContent } from '#lib/server/content.js';
import { sectionsOf } from '#lib/server/content-sections.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	Response.json(sectionsOf(getContent().payload).manifest, {
		headers: { 'cache-control': 'private, no-store' },
	});
