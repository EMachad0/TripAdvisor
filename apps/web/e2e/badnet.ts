// A bad-network proxy: stands between the browser and a local server (the app, or Convex) and makes the link behave
// like the ones on the road. Works on raw TCP, so it covers page loads, the service worker's own fetches, media and the
// Convex WebSocket alike (Playwright's and DevTools' throttling miss the worker's fetches).
//
//   good     bytes pass through
//   slow     round trip and bandwidth of a poor mobile link (rttMs, bytesPerSec, shared by all connections)
//   trickle  answers start, then stop: each connection gets `trickleBytes` and nothing after (headers, no body)
//   stall    lie-fi: connections open, requests go out, nothing ever comes back
//   offline  connections are refused at once
//
// `set` changes the mode for open connections too, as when the phone leaves coverage.
import net from 'node:net';

export type NetMode = 'good' | 'slow' | 'trickle' | 'stall' | 'offline';

export interface BadNetOptions {
	/** Where the proxy listens (127.0.0.1). */
	port: number;
	/** The real server's port (127.0.0.1). */
	target: number;
	/** `slow`: round trip, half of it added in each direction. */
	rttMs?: number;
	/** `slow`: bandwidth towards the browser, shared by all connections. */
	bytesPerSec?: number;
	/** `trickle`: bytes each connection still gets. */
	trickleBytes?: number;
}

/** `slow`: bytes one connection may have on the way. */
const WINDOW = 32_000;

export class BadNet {
	mode: NetMode = 'good';
	/** Requests for this path break off, on any link: a file that never arrives. */
	broken: string | null = null;
	/** Bytes sent towards the browser since the last `resetCounters`. */
	bytesDown = 0;
	connections = 0;
	/** Times the browser sent something (requests, socket messages) since the last `resetCounters`. */
	requests = 0;

	readonly #opts: Required<BadNetOptions>;
	readonly #server: net.Server;
	readonly #sockets = new Set<net.Socket>();
	/** When the shared `slow` link is free again. */
	#freeAt = 0;

	constructor(opts: BadNetOptions) {
		this.#opts = { rttMs: 400, bytesPerSec: 30_000, trickleBytes: 2000, ...opts };
		this.#server = net.createServer((client) => {
			this.#connect(client);
		});
	}

	listen(): Promise<void> {
		return new Promise((resolve, reject) => {
			this.#server.once('error', reject);
			this.#server.listen(this.#opts.port, '127.0.0.1', resolve);
		});
	}

	async close(): Promise<void> {
		for (const s of this.#sockets) s.destroy();
		await new Promise<void>((resolve) => {
			this.#server.close(() => {
				resolve();
			});
		});
	}

	set(mode: NetMode): void {
		this.mode = mode;
		this.#freeAt = 0;
		if (mode === 'offline') for (const s of this.#sockets) s.destroy();
	}

	resetCounters(): void {
		this.bytesDown = 0;
		this.connections = 0;
		this.requests = 0;
	}

	#connect(client: net.Socket): void {
		if (this.mode === 'offline') {
			client.resetAndDestroy();
			return;
		}
		this.connections++;
		const server = net.connect(this.#opts.target, '127.0.0.1');
		let trickled = 0;
		/** Bytes on the way to the browser, and what the server still holds back. */
		let queued = 0;
		const held: Buffer[] = [];
		// Sent in order whichever timer comes first: on a fast link their delays differ by less than a millisecond.
		const flying: Buffer[] = [];
		// One queue for the whole link: a background download slows the page down, as it does for real. A server only
		// has WINDOW bytes on the way per connection (TCP's window), so a request given up frees the link soon.
		const pump = (): void => {
			while (queued < WINDOW && !client.destroyed) {
				const chunk = held.shift();
				if (chunk === undefined) {
					server.resume();
					return;
				}
				const part = chunk.subarray(0, 1400);
				if (chunk.length > part.length) held.unshift(chunk.subarray(part.length));
				queued += part.length;
				flying.push(part);
				const start = Math.max(Date.now(), this.#freeAt);
				this.#freeAt = start + (part.length / this.#opts.bytesPerSec) * 1000;
				this.#later(this.#freeAt - Date.now() + this.#opts.rttMs / 2, () => {
					const next = flying.shift();
					if (next === undefined) return;
					queued -= next.length;
					if (this.mode !== 'stall') this.#send(client, next);
					pump();
				});
			}
		};
		for (const s of [client, server]) {
			this.#sockets.add(s);
			s.setNoDelay(true);
			s.on('error', () => undefined);
			s.on('close', () => {
				this.#sockets.delete(s);
				client.destroy();
				server.destroy();
			});
		}
		// Bytes that met a dead link are lost, as on the road: only a new request brings an answer after it recovers.
		client.on('data', (chunk) => {
			this.requests++;
			if (this.broken !== null && chunk.includes(`GET ${this.broken} HTTP/`)) {
				client.destroy();
				return;
			}
			if (this.mode === 'stall') return;
			const wait = this.mode === 'slow' ? this.#opts.rttMs / 2 : 0;
			this.#later(wait, () => server.write(chunk));
		});
		server.on('data', (chunk) => {
			if (this.mode === 'stall') return;
			if (this.mode === 'trickle') {
				const left = this.#opts.trickleBytes - trickled;
				trickled += chunk.length;
				if (left > 0) this.#send(client, chunk.subarray(0, left));
				return;
			}
			if (this.mode !== 'slow') {
				this.#send(client, chunk);
				return;
			}
			held.push(chunk);
			server.pause();
			pump();
		});
	}

	#send(client: net.Socket, bytes: Buffer): void {
		if (client.destroyed) return;
		this.bytesDown += bytes.length;
		client.write(bytes);
	}

	#later(ms: number, fn: () => void): void {
		if (ms <= 0) fn();
		else setTimeout(fn, ms);
	}
}
