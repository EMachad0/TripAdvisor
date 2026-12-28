// The sign-in form action (plan section 6, spike S10): works with JavaScript off, so password managers keep
// working. It calls the Better Auth proxy server-side and forwards its Set-Cookie headers.
import { fail, redirect } from '@sveltejs/kit';
import { applySetCookies } from '#lib/server/auth-cookies.js';
import { safeRedirectTarget } from '#lib/server/auth-guard.js';
import type { Actions, PageServerLoad } from './$types';

/** The sign-in service gets this long; the browser gives up a little later (+page.svelte). */
const SERVICE_TIMEOUT_MS = 12_000;
/** What Better Auth answers when it looked and refused: unknown user or wrong password, or not a possible username. */
const REFUSED = new Set([401, 422]);

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.token !== undefined)
		redirect(303, safeRedirectTarget(url.searchParams.get('redirectTo')));
};

const field = (data: FormData, name: string): string => {
	const value = data.get(name);
	return typeof value === 'string' ? value : '';
};

export const actions: Actions = {
	default: async (event) => {
		const data = await event.request.formData();
		const username = field(data, 'username').trim();
		const password = field(data, 'password');
		if (username === '' || password === '') {
			return fail(400, { username, message: 'Enter your username and password.' });
		}
		// Everything but a real refusal is the service's trouble, not the traveler's typing: say which one it is.
		const response = await event
			.fetch('/api/auth/sign-in/username', {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: event.url.origin },
				body: JSON.stringify({ username, password, rememberMe: true }),
				signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
			})
			.catch(() => null);
		if (response?.status === 429) {
			return fail(429, { username, message: 'Too many attempts. Try again in 10 minutes.' });
		}
		if (response !== null && REFUSED.has(response.status)) {
			return fail(400, { username, message: 'Wrong username or password.' });
		}
		if (response?.ok !== true) {
			return fail(503, {
				username,
				message: 'The sign-in service did not answer. Try again in a moment.',
				unanswered: true,
			});
		}
		applySetCookies(event.cookies, response);
		redirect(303, safeRedirectTarget(event.url.searchParams.get('redirectTo')));
	},
};
