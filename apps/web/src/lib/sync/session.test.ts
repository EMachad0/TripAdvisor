import { expect, test, vi } from 'vitest';

vi.mock('convex-svelte', () => ({ getConvexClient: () => null }));

const { sessionAnswer } = await import('./session.svelte');
const { ME_KEY, mirrorKey } = await import('./mirror');

test('only a 401 means signed out', () => {
	expect(sessionAnswer(401, null)).toEqual({ kind: 'out' });
	expect(sessionAnswer(200, { role: 'guest', username: 'ana' })).toEqual({
		kind: 'in',
		me: { role: 'guest', username: 'ana' },
	});
	for (const [status, body] of [
		[200, '<html>captive portal</html>'],
		[200, null],
		[200, {}],
		[403, {}],
		[502, null],
		[503, { error: 'unavailable' }],
	] as const)
		expect(sessionAnswer(status, body), String(status)).toEqual({ kind: 'unknown' });
});

test('the member is mirrored under the key the service worker writes', () => {
	expect(mirrorKey('members:me', {})).toBe(ME_KEY);
});
