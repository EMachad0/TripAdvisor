import type { ConvexClient } from 'convex/browser';
import { expect, test } from 'vitest';
import { reauthenticate, rememberAuth } from './auth';

type Fetcher = Parameters<ConvexClient['setAuth']>[0];

/** A client that only records the fetchers it is given. */
function fakeClient(): { client: ConvexClient; given: Fetcher[] } {
	const given: Fetcher[] = [];
	const client = { setAuth: (f: Fetcher) => given.push(f) } as unknown as ConvexClient;
	rememberAuth(client);
	return { client, given };
}
const fresh = { forceRefreshToken: true };
const settled = (p: Promise<unknown>): Promise<unknown> =>
	Promise.race([
		p,
		new Promise((r) =>
			setTimeout(() => {
				r('still waiting');
			}, 20),
		),
	]);

test('the fetcher of the last setAuth answers', async () => {
	const { client, given } = fakeClient();
	client.setAuth(() => Promise.resolve('token'));
	expect(await given[0]?.(fresh)).toBe('token');
});

test('a fetch that a newer setAuth replaced never settles, whether it worked or failed', async () => {
	const { client, given } = fakeClient();
	let arrive: (token: string) => void = () => undefined;
	client.setAuth(() => new Promise<string>((r) => (arrive = r)));
	const first = Promise.resolve(given[0]?.(fresh));
	let fail: (error: Error) => void = () => undefined;
	client.setAuth(() => new Promise<string>((_, r) => (fail = r)));
	const second = Promise.resolve(given[1]?.(fresh));
	client.setAuth(() => Promise.resolve('newest'));
	arrive('old');
	fail(new Error('old'));
	expect(await settled(first)).toBe('still waiting');
	expect(await settled(second)).toBe('still waiting');
	expect(await given[2]?.(fresh)).toBe('newest');
});

test('reauthenticate hands the same fetcher back', async () => {
	const { client, given } = fakeClient();
	expect(reauthenticate(client)).toBe(false);
	client.setAuth(() => Promise.resolve('token'));
	expect(reauthenticate(client)).toBe(true);
	expect(await given[1]?.(fresh)).toBe('token');
});
