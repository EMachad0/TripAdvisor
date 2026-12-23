// The city map's street tiles on a bad link. They are never saved for offline, so with no network, or a dying one, they
// fail or simply never come. Leaflet asks for a tile once and leaves the hole: this keeps count of what is missing in
// view, says when that is worth a line on the map, and asks again until it is there.
import type { TileEvent } from 'leaflet';

/** A tile not here after this long counts as missing (it may still come). */
export const LATE_MS = 4000;
/** Missing tiles are asked for again after this long, then twice as long each time, up to RETRY_MAX_MS. */
export const RETRY_MS = 10_000;
export const RETRY_MAX_MS = 120_000;

type TileEventName = 'tileloadstart' | 'tileload' | 'tileerror' | 'tileunload' | 'tileabort';

/** The part of a Leaflet tile layer this uses. */
export interface TileSource {
	on(type: TileEventName, fn: (e: TileEvent) => void): unknown;
	off(type: TileEventName, fn: (e: TileEvent) => void): unknown;
}

export interface TileWatch {
	/** The network is back: ask for every missing tile now. */
	retry: () => void;
	stop: () => void;
}

interface Tile {
	state: 'loading' | 'loaded' | 'failed';
	since: number;
}

/** A third of the view: one tile the server does not have is no reason to blame the connection. */
const worthALine = (missing: number, all: number): boolean => missing > 0 && missing * 3 >= all;

/** `onmissing(true)` when a good part of the tiles in view is missing, `false` once they are back. */
export function watchTiles(source: TileSource, onmissing: (missing: boolean) => void): TileWatch {
	const tiles = new Map<HTMLElement, Tile>();
	let told = false;
	let lastLoad = 0;
	let delay = RETRY_MS;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let lateTimer: ReturnType<typeof setTimeout> | undefined;

	const isMissing = (t: Tile, now: number): boolean =>
		t.state === 'failed' || (t.state === 'loading' && now - t.since >= LATE_MS);

	function check(): void {
		const now = Date.now();
		let missing = 0;
		let loading = false;
		for (const t of tiles.values()) {
			if (isMissing(t, now)) missing++;
			else if (t.state === 'loading') loading = true;
		}
		clearTimeout(lateTimer);
		if (loading) lateTimer = setTimeout(check, LATE_MS / 4);
		if (missing === 0) {
			clearTimeout(retryTimer);
			retryTimer = undefined;
			delay = RETRY_MS;
		} else retryTimer ??= setTimeout(again, delay);
		const say = worthALine(missing, tiles.size);
		if (say !== told) {
			told = say;
			onmissing(say);
		}
	}

	/**
	 * Setting the address again makes the browser ask again; Leaflet's own load handler then shows the tile. That
	 * drops a download under way, so a late tile is only asked for again when the link is dead (`stalled`).
	 */
	function ask(stalled: boolean): void {
		const now = Date.now();
		for (const [el, t] of tiles) {
			if (!isMissing(t, now) || (t.state === 'loading' && !stalled)) continue;
			if (!('src' in el) || typeof el.src !== 'string') continue;
			// `since` stays: a tile that was missing is missing until it is here, so the line does not blink.
			t.state = 'loading';
			const { src } = el;
			el.src = src;
		}
	}

	function again(): void {
		retryTimer = undefined;
		ask(Date.now() - lastLoad >= delay);
		delay = Math.min(delay * 2, RETRY_MAX_MS);
		check();
	}

	const set = (state: Tile['state']) => (e: TileEvent) => {
		const since = state === 'loading' ? Date.now() : (tiles.get(e.tile)?.since ?? Date.now());
		tiles.set(e.tile, { state, since });
		// The link works again: what is still missing is worth asking for soon.
		if (state === 'loaded') {
			delay = RETRY_MS;
			lastLoad = Date.now();
		}
		check();
	};
	const drop = (e: TileEvent): void => {
		tiles.delete(e.tile);
		check();
	};
	const handlers: [TileEventName, (e: TileEvent) => void][] = [
		['tileloadstart', set('loading')],
		['tileload', set('loaded')],
		['tileerror', set('failed')],
		['tileunload', drop],
		['tileabort', drop],
	];
	for (const [type, fn] of handlers) source.on(type, fn);

	return {
		retry() {
			clearTimeout(retryTimer);
			retryTimer = undefined;
			delay = RETRY_MS;
			ask(true);
			check();
		},
		stop() {
			for (const [type, fn] of handlers) source.off(type, fn);
			clearTimeout(retryTimer);
			clearTimeout(lateTimer);
			tiles.clear();
		},
	};
}
