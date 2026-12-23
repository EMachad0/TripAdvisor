import { expect, test } from 'vitest';
import type { OfflineMeta } from '../../service-worker/strategy';
import { missed, retryDue, tooSoon } from './missing';

const T = Date.UTC(2027, 0, 5);
const HOUR = 3_600_000;

test('a 404 is settled the second time and then asked for again at growing intervals', () => {
	const once = missed(undefined, 404, 'a', T);
	expect(once.settled).toBe(false);
	expect(tooSoon(once, 'a', T)).toBe(false);
	let miss = missed(once, 404, 'a', T);
	expect(miss.settled).toBe(true);
	const gaps: number[] = [];
	for (let i = 0; i < 6; i++) {
		gaps.push((Date.parse(miss.next) - T) / HOUR);
		miss = missed(miss, 404, 'a', T);
	}
	expect(gaps).toEqual([1, 6, 24, 72, 168, 168]);
});

test.each([502, 429])('a %i settles only when it comes again and again', (status) => {
	const one = missed(undefined, status, 'a', T);
	expect(one.settled).toBe(false);
	expect(tooSoon(one, 'a', T)).toBe(false);
	const two = missed(one, status, 'a', T);
	expect(two.settled).toBe(false);
	const three = missed(two, 500, 'a', T);
	expect(three.settled).toBe(true);
	expect(tooSoon(three, 'a', T)).toBe(true);
});

test('another tag is another file: asked for at once, counted from the start', () => {
	const miss = missed(missed(undefined, 404, 'a', T), 404, 'a', T);
	expect(tooSoon(miss, 'a', T + HOUR / 2)).toBe(true);
	expect(tooSoon(miss, 'b', T)).toBe(false);
	expect(missed(miss, 404, 'b', T).n).toBe(1);
});

test('a complete copy is looked at again when a missing file is due', () => {
	const meta = {
		missing: { '/map/x.webp': missed(missed(undefined, 404, 'a', T), 404, 'a', T) },
	} as unknown;
	expect(retryDue(meta as OfflineMeta, T)).toBe(false);
	expect(retryDue(meta as OfflineMeta, T + HOUR)).toBe(true);
});
