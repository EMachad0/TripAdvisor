import { expect, test } from 'vitest';
import { Quiet } from './quiet';

test('a touch holds new files back for a moment and ends none', () => {
	let now = 0;
	const quiet = new Quiet(() => now);
	const { signal } = quiet;
	quiet.touched();
	expect(quiet.busyFor()).toBeGreaterThan(0);
	expect(signal.aborted).toBe(false);
	now = 5000;
	expect(quiet.busyFor()).toBe(0);
});

test('a request somebody waits for ends the files under way, until it is over', () => {
	let now = 0;
	const quiet = new Quiet(() => now);
	const { signal } = quiet;
	quiet.note({ id: 'a', waiting: true });
	quiet.note({ id: 'b', waiting: true });
	expect(signal.aborted).toBe(true);
	now = 10_000;
	quiet.note({ id: 'a', waiting: false });
	expect(quiet.busyFor()).toBeGreaterThan(5000);
	quiet.note({ id: 'b', waiting: false });
	now = 12_000;
	expect(quiet.busyFor()).toBe(0);
	expect(quiet.signal.aborted).toBe(false);
});

test('a request whose end was never reported does not hold the copy for ever', () => {
	let now = 0;
	const quiet = new Quiet(() => now);
	quiet.note({ id: 'a', waiting: true });
	now = 60_000;
	expect(quiet.busyFor()).toBe(0);
	expect(quiet.signal.aborted).toBe(false);
});
