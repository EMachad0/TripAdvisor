// The city map's street tiles on a bad link: when to say so, and asking again until they are there.
import type { TileEvent } from 'leaflet';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { LATE_MS, RETRY_MS, watchTiles, type TileSource, type TileWatch } from './tile-watch.ts';

type Fire = (type: string, tile: FakeTile) => void;

/** An <img> that counts how often its address was set. */
class FakeTile {
	asked = 0;
	get src(): string {
		return '/tiles/3/1/1.png';
	}
	set src(_url: string) {
		this.asked++;
	}
}

function setup(): { fire: Fire; told: boolean[]; watch: TileWatch } {
	const handlers = new Map<string, (e: TileEvent) => void>();
	const source: TileSource = {
		on: (type, fn) => handlers.set(type, fn),
		off: (type) => handlers.delete(type),
	};
	const told: boolean[] = [];
	const watch = watchTiles(source, (missing) => told.push(missing));
	return {
		fire: (type, tile) => handlers.get(type)?.({ tile } as unknown as TileEvent),
		told,
		watch,
	};
}

describe('watchTiles', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	test('tiles that load say nothing', () => {
		const { fire, told } = setup();
		const tile = new FakeTile();
		fire('tileloadstart', tile);
		fire('tileload', tile);
		vi.advanceTimersByTime(60_000);
		expect(told).toEqual([]);
		expect(tile.asked).toBe(0);
	});

	test('failed tiles are reported, asked for again, and the line goes once they load', () => {
		const { fire, told } = setup();
		const tile = new FakeTile();
		fire('tileloadstart', tile);
		fire('tileerror', tile);
		expect(told).toEqual([true]);
		vi.advanceTimersByTime(RETRY_MS);
		expect(tile.asked).toBe(1);
		// Still missing while it is asked for: the line does not blink.
		expect(told).toEqual([true]);
		fire('tileload', tile);
		expect(told).toEqual([true, false]);
		vi.advanceTimersByTime(60_000);
		expect(tile.asked).toBe(1);
	});

	test('tiles that never answer count as missing after a few seconds', () => {
		const { fire, told } = setup();
		fire('tileloadstart', new FakeTile());
		vi.advanceTimersByTime(LATE_MS - 1000);
		expect(told).toEqual([]);
		vi.advanceTimersByTime(2000);
		expect(told).toEqual([true]);
	});

	test('one missing tile among many is not blamed on the connection', () => {
		const { fire, told } = setup();
		for (let i = 0; i < 9; i++) {
			const tile = new FakeTile();
			fire('tileloadstart', tile);
			fire('tileload', tile);
		}
		const bad = new FakeTile();
		fire('tileloadstart', bad);
		fire('tileerror', bad);
		expect(told).toEqual([]);
	});

	test('a slow link that still delivers does not have its downloads restarted', () => {
		const { fire } = setup();
		const slow = new FakeTile();
		const other = new FakeTile();
		fire('tileloadstart', slow);
		fire('tileloadstart', other);
		vi.advanceTimersByTime(RETRY_MS);
		fire('tileload', other);
		const before = slow.asked;
		vi.advanceTimersByTime(RETRY_MS - 1000);
		expect(slow.asked).toBe(before);
	});

	test('back online: every missing tile is asked for at once; after stop, none', () => {
		const { fire, watch } = setup();
		const tile = new FakeTile();
		fire('tileloadstart', tile);
		fire('tileerror', tile);
		watch.retry();
		expect(tile.asked).toBe(1);
		watch.stop();
		vi.advanceTimersByTime(600_000);
		expect(tile.asked).toBe(1);
	});
});
