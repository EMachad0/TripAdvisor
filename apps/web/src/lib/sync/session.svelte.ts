// Who is signed in (one per tab): members.me, live over the query mirror, so the app knows its member with no network.
//
// The app leaves for /login only when the server says so: a 401 from GET /api/session (or /api/content). A failed
// request, a stalled one or a 5xx never does, and neither does an Unauthenticated from the socket alone, which an
// offline start produces by itself (its token has not arrived); that only makes this module ask /api/session.
import { getConvexClient } from 'convex-svelte';
import { api } from '#convex/_generated/api.js';
import { accessErrorCode } from '#lib/access-error.js';
import type { Me } from '#lib/members.js';
import { fetchWhole } from '#lib/net/patient.js';
import { lacksAuth, reauthenticate } from './auth';
import { inTime } from './in-time';
import { ME_KEY, type Mirror } from './mirror';

/** Ask the server at most this often when the socket keeps refusing. */
const ASK_GAP_MS = 5000;
/** Not known yet and the server did not answer: ask again after this. */
const RETRY_MS = 5000;
/** The same with a known member, while the socket has no token: the app works, only live data waits. */
const RETRY_KNOWN_MS = 20_000;
/** After handing the socket its token fetcher again: long enough for a slow fetch, which asking again would replace. */
const RETRY_TOKEN_MS = 45_000;
/** Reading the saved member takes milliseconds; past this the database is broken, and the server is asked. */
const SAVED_MS = 5000;

export type SessionAnswer = { kind: 'in'; me: Me } | { kind: 'out' } | { kind: 'unknown' };

/** Reads an answer of GET /api/session. Anything but a clear yes or no is "unknown". */
export function sessionAnswer(status: number, body: unknown): SessionAnswer {
	if (status === 401) return { kind: 'out' };
	if (status !== 200 || typeof body !== 'object' || body === null) return { kind: 'unknown' };
	const { role, username } = body as Partial<Me>;
	if (role !== 'owner' && role !== 'guest') return { kind: 'unknown' };
	return { kind: 'in', me: { role, username: username ?? null } };
}

async function askServer(): Promise<SessionAnswer> {
	try {
		const { res, body } = await fetchWhole('/api/session');
		const json: unknown = res.ok ? JSON.parse(new TextDecoder().decode(body)) : null;
		return sessionAnswer(res.status, json);
	} catch {
		return { kind: 'unknown' };
	}
}

export class Session {
	me = $state.raw<Me | null>(null);
	/** Nothing is saved and the server has not answered. */
	unreachable = $state(false);

	#mirror: Mirror | null = null;
	#asking = false;
	#askedAt = 0;
	#ended = false;
	#again: ReturnType<typeof setTimeout> | undefined;

	/** Subscribe to members.me and, with no saved answer, ask the server. Safe to call more than once. */
	start(mirror: Mirror | null): void {
		if (this.#mirror !== null || mirror === null) return;
		this.#mirror = mirror;
		getConvexClient().onUpdate(
			api.members.me,
			{},
			(me) => {
				this.#know(me);
			},
			(error) => {
				if (accessErrorCode(error) === 'Unauthenticated') void this.ask();
			},
		);
		void inTime(mirror.ready, SAVED_MS, 'the saved member')
			.catch((error: unknown) => {
				console.warn('session: asking the server', error);
			})
			.then(() => {
				// The subscription's own callback for a mirrored row runs in the same turn.
				if (this.me === null && mirror.get(ME_KEY) === undefined) void this.ask();
			});
	}

	/** Ask the server whether the session still stands. */
	async ask(): Promise<void> {
		if (this.#asking || this.#ended || Date.now() - this.#askedAt < ASK_GAP_MS) return;
		this.#asking = true;
		this.#askedAt = Date.now();
		const answer = await askServer();
		this.#asking = false;
		switch (answer.kind) {
			case 'in': {
				if (this.me === null) {
					this.#mirror?.record(ME_KEY, answer.me);
					this.#know(answer.me);
				}
				// Signed in, yet the socket has no token (its fetch gave up on a bad link): hand it the fetcher again.
				const client = getConvexClient();
				if (lacksAuth(client)) {
					reauthenticate(client);
					// That fetch may give up as well.
					this.#askAgain(RETRY_TOKEN_MS, () => lacksAuth(client));
				}
				return;
			}
			case 'out':
				await this.end();
				return;
			case 'unknown': {
				const known = this.me !== null;
				if (known && !lacksAuth(getConvexClient())) return;
				if (!known) this.unreachable = true;
				this.#askAgain(known ? RETRY_KNOWN_MS : RETRY_MS);
			}
		}
	}

	#askAgain(after: number, still: () => boolean = () => true): void {
		clearTimeout(this.#again);
		this.#again = setTimeout(() => {
			if (still()) void this.ask();
		}, after);
	}

	/** The server said so: forget who was signed in and go to the sign-in page. */
	async end(): Promise<void> {
		if (this.#ended) return;
		this.#ended = true;
		const forgotten = this.#mirror?.forget(ME_KEY) ?? Promise.resolve();
		await inTime(forgotten, SAVED_MS, 'forgetting the member').catch(() => undefined);
		const here = `${location.pathname}${location.search}`;
		location.replace(here === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(here)}`);
	}

	#know(me: Me): void {
		if (this.#ended) return;
		this.me = me;
		this.unreachable = false;
	}
}

export const session = new Session();
