// When the automatic update may use the link. It steps back while the traveler does something: a touch or a key keeps
// new files from starting for a moment, and a request somebody waits for (the service worker reports them: a page, a
// photo) also ends the files under way, which are fetched again later. Tested in quiet.test.ts.
import type { WaitNote } from '../../service-worker/strategy.ts';

/** After a touch, a key or a scroll. */
const TOUCH_MS = 2000;
/** After the last awaited request: the page it brought asks for its photos next. */
const SETTLE_MS = 1000;
/** A request whose end was never reported (the browser stopped the worker) counts no longer than this. */
const WAIT_MAX_MS = 30_000;

export class Quiet {
	#until = 0;
	/** Awaited requests by id, with the time they stop counting. */
	readonly #waits = new Map<string, number>();
	#yield = new AbortController();
	readonly #now: () => number;

	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	/** Aborted when somebody waits for the network: files under way must give way. */
	get signal(): AbortSignal {
		if (this.#yield.signal.aborted && this.#waiting() === 0) this.#yield = new AbortController();
		return this.#yield.signal;
	}

	touched(): void {
		this.#until = Math.max(this.#until, this.#now() + TOUCH_MS);
	}

	note({ id, waiting }: WaitNote): void {
		if (waiting) {
			this.#waits.set(id, this.#now() + WAIT_MAX_MS);
			this.#yield.abort();
		} else if (this.#waits.delete(id)) {
			this.#until = Math.max(this.#until, this.#now() + SETTLE_MS);
		}
	}

	/** How long until the link may be free: 0 when it is. */
	busyFor(): number {
		return Math.max(0, this.#until - this.#now(), this.#waiting());
	}

	/** Resolves once nothing is going on. Rejects when `signal` is aborted. */
	async free(signal: AbortSignal): Promise<void> {
		for (let ms = this.busyFor(); ms > 0; ms = this.busyFor()) {
			signal.throwIfAborted();
			// In short steps: an awaited request ends without saying so here.
			await new Promise((resolve) => setTimeout(resolve, Math.min(ms, 250)));
		}
	}

	#waiting(): number {
		let left = 0;
		for (const [id, end] of this.#waits) {
			if (end <= this.#now()) this.#waits.delete(id);
			else left = Math.max(left, end - this.#now());
		}
		return left;
	}
}
