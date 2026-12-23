// GET /api/session: is this browser still signed in, and as whom? The one definitive answer the app acts on:
//   200 {role, username}   signed in
//   401                    signed out, expired or revoked (the stale cookies go with it)
//   503                    not known right now (Convex or the sign-in service did not answer, or the token was stale)
// The app itself reads members.me live over the socket and asks here when it has no saved answer yet, or when the
// socket says Unauthenticated, which after an offline start may only mean that its token has not arrived.
import { memberOf, refusal } from '#lib/server/member.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const member = await memberOf(event);
	if (member.kind !== 'in') return refusal(member.kind);
	return Response.json(member.me, { headers: { 'cache-control': 'private, no-store' } });
};
