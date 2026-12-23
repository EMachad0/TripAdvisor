// Fetching on a link that may stop at any point (the road in China: 20% loss, 15 to 60 KB/s). A request here is given
// up when nothing arrives for a while, counted again from every chunk: a slow body is waited for, a dead one is not,
// and a total time limit would confuse the two. Shared by the page and the service worker; no app imports.

/** Nothing arrived for this long: the connection is taken as dead. */
export const IDLE_MS = 12_000;

/** What a gave-up request rejects with (a TypeError, as for any network failure of fetch). */
export class StalledError extends TypeError {
	constructor(url: string) {
		// The words libraries look for to tell a network failure from a bug (is-network-error, used by the auth client).
		super('Failed to fetch');
		this.name = 'TypeError';
		this.cause = `nothing arrived from ${url}`;
	}
}

export interface WholeResponse {
	/** The network's own response (status, headers, redirected, type); its body has been read. */
	res: Response;
	/** The complete body. */
	body: Uint8Array<ArrayBuffer>;
}

type Input = string | URL | Request;
const urlOf = (input: Input): string => (input instanceof Request ? input.url : String(input));

/** Fetch and read the whole body, giving up once nothing arrives for `idleMs`. */
export async function fetchWhole(
	input: Input,
	init: RequestInit = {},
	idleMs: number = IDLE_MS,
): Promise<WholeResponse> {
	const abort = new AbortController();
	const outer = init.signal ?? null;
	const onOuter = (): void => {
		abort.abort(outer?.reason);
	};
	if (outer?.aborted === true) onOuter();
	outer?.addEventListener('abort', onOuter);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stall: (error: Error) => void = () => undefined;
	const stalled = new Promise<never>((_, reject) => {
		stall = reject;
	});
	stalled.catch(() => undefined);
	const alive = (): void => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			stall(new StalledError(urlOf(input)));
			abort.abort();
		}, idleMs);
	};
	alive();
	try {
		const res = await Promise.race([fetch(input, { ...init, signal: abort.signal }), stalled]);
		alive();
		const chunks: Uint8Array[] = [];
		let size = 0;
		const reader = res.body?.getReader();
		while (reader !== undefined) {
			const { done, value } = await Promise.race([reader.read(), stalled]);
			if (done) break;
			alive();
			chunks.push(value);
			size += value.byteLength;
		}
		const body = new Uint8Array(size);
		let at = 0;
		for (const c of chunks) {
			body.set(c, at);
			at += c.byteLength;
		}
		return { res, body };
	} finally {
		clearTimeout(timer);
		outer?.removeEventListener('abort', onOuter);
	}
}

/** Statuses that carry no body: a Response with one cannot be built. */
const NO_BODY = new Set([101, 204, 205, 304]);

/** A response made of a fully read body, safe to keep in a cache or hand to a page: it cannot stop half way. */
export function rebuilt({ res, body }: WholeResponse): Response {
	const headers = new Headers(res.headers);
	// The body is already decoded.
	headers.delete('content-encoding');
	headers.delete('content-length');
	return new Response(NO_BODY.has(res.status) ? null : body, {
		status: res.status,
		statusText: res.statusText,
		headers,
	});
}

/** `fetch` for libraries: the same call, but it always settles. */
export const boundedFetch = async (input: Input, init?: RequestInit): Promise<Response> =>
	rebuilt(await fetchWhole(input, init));

/** Thrown inside `retrying` for a failure that trying again cannot mend. */
export class Final extends Error {}

/** Run `task` up to `tries` times, waiting baseMs, 2 × baseMs, … between them. A `Final` ends it at once. */
export async function retrying<T>(
	task: () => Promise<T>,
	{ tries, baseMs }: { tries: number; baseMs: number },
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await task();
		} catch (error) {
			if (error instanceof Final || attempt >= tries) throw error;
			await new Promise((resolve) => setTimeout(resolve, baseMs * 2 ** (attempt - 1)));
		}
	}
}
