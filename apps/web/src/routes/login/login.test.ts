// The sign-in action: "Wrong username or password" only for a real refusal; anything else is the service's trouble.
import { describe, expect, test } from 'vitest';
import { actions } from './+page.server.ts';

type Action = NonNullable<(typeof actions)['default']>;
type Event = Parameters<Action>[0];

const action = (event: Event): ReturnType<Action> => {
	const run = actions['default'];
	if (run === undefined) throw new Error('the login page has no sign-in action');
	return run(event);
};

async function signIn(answer: () => Promise<Response>): Promise<unknown> {
	const body = new FormData();
	body.set('username', 'someone');
	body.set('password', 'a-password');
	const url = new URL('https://trip.test/login');
	return await action({
		request: new Request(url, { method: 'POST', body }),
		url,
		fetch: answer,
	} as unknown as Event);
}
const status = (code: number) => () => Promise.resolve(new Response('{}', { status: code }));

describe('sign-in action', () => {
	test.each([401, 422])('a refusal (%i) blames the username or password', async (code) => {
		expect(await signIn(status(code))).toMatchObject({
			status: 400,
			data: { username: 'someone', message: 'Wrong username or password.' },
		});
	});

	test.each([403, 404, 500, 502, 503])('an error (%i) does not', async (code) => {
		expect(await signIn(status(code))).toMatchObject({
			status: 503,
			data: { username: 'someone', message: expect.stringContaining('did not answer') as string },
		});
	});

	test('no answer at all keeps the username and says so', async () => {
		expect(await signIn(() => Promise.reject(new TypeError('fetch failed')))).toMatchObject({
			status: 503,
			data: { username: 'someone', message: expect.stringContaining('did not answer') as string },
		});
	});

	test('too many attempts', async () => {
		expect(await signIn(status(429))).toMatchObject({ status: 429 });
	});
});
