// GET /api/content: which content is current (a version and one hash per section), a few hundred bytes. The app asks
// on every start and return, and fetches only the sections whose hash it does not have (#lib/content/store.svelte.ts).
// Signed out: 401. The member is checked here and not on each section: a section's address holds a hash that only this
// answer gives away.
import { getContent } from '#lib/server/content.js';
import { sectionsOf } from '#lib/server/content-sections.js';
import { memberOf, refusal } from '#lib/server/member.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const member = await memberOf(event);
	if (member.kind !== 'in') return refusal(member.kind);
	return Response.json(sectionsOf(getContent().payload).manifest, {
		headers: { 'cache-control': 'private, no-store' },
	});
};
