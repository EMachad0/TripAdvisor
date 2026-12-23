// Where the traveler is, and what a travel day looks like, at one instant. The legs are made up; their shape (days,
// zones, a train at 16:38, a red-eye at 01:10, two trains in one day) is the trip's.
import { describe, expect, test } from 'vitest';
import {
	dayStart,
	instantOf,
	nextFlight,
	nextMove,
	positionAt,
	stayName,
	todayModel,
	tripClock,
	type Leg,
	type TodayModel,
	type TripPlace,
} from '../src/trip.ts';

const stay = (id: string, city: string, start: string, end: string, o: Partial<Leg> = {}): Leg => ({
	id,
	type: 'stay',
	country: 'china',
	city,
	title: `${id} hostel`,
	start,
	end,
	...o,
});
const train = (id: string, start: string, end?: string, o: Partial<Leg> = {}): Leg => ({
	id,
	type: 'transport',
	title: id,
	start,
	...(end === undefined ? {} : { end }),
	...o,
});
const flight = (id: string, from: string, to: string, start: string, end: string): Leg => ({
	id,
	type: 'flight',
	from,
	to,
	start,
	end,
});

const LEGS: Leg[] = [
	stay('beijing', 'beijing', '2026-12-13', '2026-12-16', { checkOut: '12:00' }),
	train('night-train', '2026-12-16T20:29', '2026-12-17T08:23', { toName: "Xi'an" }),
	stay('xian', 'xian', '2026-12-16', '2026-12-18', { checkOut: '12:00' }),
	flight('xian-dyg', 'XIY', 'DYG', '2026-12-18T19:55', '2026-12-18T21:10'),
	stay('zjj-1', 'zhangjiajie', '2026-12-18', '2026-12-20', { checkOut: '14:00' }),
	stay('zjj-2', 'zhangjiajie', '2026-12-20T14:00', '2026-12-22T12:00', { checkOut: '12:00' }),
	train('to-furong', '2026-12-22T12:40', '2026-12-22T13:03', { toName: 'Furongzhen' }),
	train('to-fenghuang', '2026-12-22T19:45', '2026-12-22T20:25', { toName: 'Fenghuang Gucheng' }),
	stay('fenghuang', 'fenghuang', '2026-12-22', '2026-12-24', { checkOut: '12:00' }),
	train('to-chongqing', '2026-12-24T16:38', '2026-12-24T20:25', { toName: 'Chongqing East' }),
	stay('chongqing-1', 'chongqing', '2026-12-24', '2026-12-28', { checkOut: '12:00' }),
	stay('chongqing-2', 'chongqing', '2026-12-28', '2027-01-02'),
	flight('ckg-cnx', 'CKG', 'CNX', '2027-01-02T15:25', '2027-01-02T17:15'),
	stay('chiang-mai', 'chiang-mai', '2027-01-02', '2027-01-06', { country: 'thailand' }),
	stay('bangkok', 'bangkok', '2027-01-06', '2027-01-10', { country: 'thailand' }),
	flight('bkk-sin', 'BKK', 'SIN', '2027-01-10T12:00', '2027-01-10T15:35'),
	stay('layover', 'singapore', '2027-01-10', '2027-01-10', { country: 'singapore' }),
	flight('sin-icn', 'SIN', 'ICN', '2027-01-11T01:10', '2027-01-11T08:40'),
	stay('seoul', 'seoul', '2027-01-11', '2027-01-20', { country: 'korea' }),
	flight('icn-hnd', 'ICN', 'HND', '2027-01-20T22:50', '2027-01-21T00:55'),
	stay('tokyo', 'tokyo', '2027-01-20', '2027-01-29', { country: 'japan' }),
];

/** The stay (or the place between stays) at a local time. */
const at = (stamp: string, off: number, legs: readonly Leg[] = LEGS): string => {
	const p = positionAt(legs, instantOf(stamp, off));
	return p.stay?.id ?? p.place;
};
const live = (
	stamp: string,
	offset: number,
	legs: readonly Leg[] = LEGS,
): TodayModel<Leg, TripPlace, never, never> =>
	todayModel({ legs, today: stamp.slice(0, 10), now: stamp, offset });
/** "leave fenghuang", "move to-chongqing*" (* under way), "bed chongqing-1", "(x)" when done. */
const plan = (m: { steps: readonly { kind: string; leg: Leg; state: string }[] }): string[] =>
	m.steps.map((s) => {
		const t = `${s.kind} ${s.leg.id ?? ''}`;
		return s.state === 'done' ? `(${t})` : s.state === 'now' ? `${t}*` : t;
	});
const whole = (
	day: string,
	legs: readonly Leg[] = LEGS,
): TodayModel<Leg, TripPlace, never, never> => {
	const p = dayStart(legs, day);
	return todayModel({ legs, today: day, now: `${day}T00:00`, offset: p.offset, wholeDay: true });
};

describe('where you are', () => {
	test('a checkout and a train: the next city starts when the train arrives, not at midnight', () => {
		expect(at('2026-12-24T00:10', 8)).toBe('fenghuang');
		expect(at('2026-12-24T08:30', 8)).toBe('fenghuang');
		expect(at('2026-12-24T20:24', 8)).toBe('fenghuang');
		expect(at('2026-12-24T20:25', 8)).toBe('chongqing-1');
		expect(positionAt(LEGS, instantOf('2026-12-24T17:00', 8)).underway?.id).toBe('to-chongqing');
		expect(positionAt(LEGS, instantOf('2026-12-24T16:00', 8)).underway).toBeNull();
	});

	test('two trains in one day: each arrival counts', () => {
		expect(at('2026-12-22T12:50', 8)).toBe('zjj-2');
		expect(at('2026-12-22T15:00', 8)).toBe('Furongzhen');
		expect(positionAt(LEGS, instantOf('2026-12-22T15:00', 8))).toMatchObject({
			stay: null,
			country: 'china',
			offset: 8,
		});
		expect(at('2026-12-22T20:25', 8)).toBe('fenghuang');
	});

	test('no recorded move: the checkout time, else midday', () => {
		expect(at('2026-12-20T13:59', 8)).toBe('zjj-1');
		expect(at('2026-12-20T14:00', 8)).toBe('zjj-2');
		expect(at('2027-01-06T11:59', 7)).toBe('chiang-mai');
		expect(at('2027-01-06T12:00', 7)).toBe('bangkok');
	});

	test('a move with no time: the checkout time, else midday', () => {
		const legs = (checkOut?: string): Leg[] => [
			stay('a', 'a', '2026-12-10', '2026-12-12', checkOut === undefined ? {} : { checkOut }),
			train('bus', '2026-12-12'),
			stay('b', 'b', '2026-12-12', '2026-12-14'),
		];
		expect(at('2026-12-12T10:59', 8, legs('11:00'))).toBe('a');
		expect(at('2026-12-12T11:00', 8, legs('11:00'))).toBe('b');
		expect(at('2026-12-12T11:59', 8, legs())).toBe('a');
		expect(at('2026-12-12T12:00', 8, legs())).toBe('b');
	});

	test('a taxi with only a "leave by" time does not count as the arrival of the flight after it', () => {
		const legs = [
			...LEGS,
			train('taxi', '2027-01-02T12:30', '2027-01-02T13:10', { mode: 'Taxi', toName: 'CKG T3' }),
		];
		expect(at('2027-01-02T14:00', 8, legs)).toBe('chongqing-2');
		expect(at('2027-01-02T17:15', 7, legs)).toBe('chiang-mai');
	});

	test('a flight to another zone: arrival is an instant, 17:15 in Thailand is 18:15 in China', () => {
		expect(at('2027-01-02T02:00', 8)).toBe('chongqing-2');
		expect(at('2027-01-02T18:14', 8)).toBe('chongqing-2');
		expect(at('2027-01-02T18:15', 8)).toBe('chiang-mai');
	});

	test('a night train: the old city until it arrives next morning', () => {
		expect(at('2026-12-16T21:00', 8)).toBe('beijing');
		expect(at('2026-12-17T08:22', 8)).toBe('beijing');
		expect(positionAt(LEGS, instantOf('2026-12-17T03:00', 8)).underway?.id).toBe('night-train');
		expect(at('2026-12-17T08:23', 8)).toBe('xian');
	});

	test('a layover with no bed: from landing until the red-eye lands', () => {
		expect(at('2027-01-10T16:34', 8)).toBe('layover');
		expect(at('2027-01-10T15:34', 8)).toBe('bangkok');
		expect(at('2027-01-11T00:30', 8)).toBe('layover');
		expect(at('2027-01-11T08:40', 9)).toBe('seoul');
	});

	test('a layover left the same evening: the flight in and the flight out are told apart', () => {
		const legs = LEGS.map((l) =>
			l.id === 'sin-icn' ? { ...l, start: '2027-01-10T22:30', end: '2027-01-11T06:00' } : l,
		);
		expect(at('2027-01-10T17:00', 8, legs)).toBe('layover');
		expect(at('2027-01-11T05:59', 9, legs)).toBe('layover');
		expect(at('2027-01-11T06:00', 9, legs)).toBe('seoul');
	});

	test('days with no stay: the stay you left lasts to the end of its day, then nothing', () => {
		const legs = [
			stay('a', 'a', '2026-12-10', '2026-12-12', { checkOut: '12:00' }),
			stay('b', 'b', '2026-12-15', '2026-12-17'),
		];
		expect(at('2026-12-12T23:00', 8, legs)).toBe('a');
		expect(at('2026-12-13T00:00', 8, legs)).toBe('');
		expect(at('2026-12-15T00:00', 8, legs)).toBe('b');
	});

	test('a day trip with its own bed goes back to the longer stay', () => {
		const legs = [
			stay('long', 'a', '2026-12-10', '2026-12-16'),
			stay('trip', 'b', '2026-12-12', '2026-12-13'),
		];
		expect(at('2026-12-12T20:00', 8, legs)).toBe('trip');
		expect(at('2026-12-13T20:00', 8, legs)).toBe('long');
	});

	test('the last flight: the last city until it lands', () => {
		const legs = [
			stay('hk', 'hong-kong', '2027-02-05', '2027-02-09', { country: 'hong-kong' }),
			{
				...flight('home', 'HKG', 'GRU', '2027-02-09T23:55', '2027-02-10T16:00'),
				toName: 'São Paulo',
			},
		];
		expect(at('2027-02-10T10:00', 8, legs)).toBe('hk');
		expect(at('2027-02-10T16:00', -3, legs)).toBe('São Paulo');
		expect(tripClock(legs, instantOf('2027-02-10T17:00', -3)).offset).toBe(-3);
	});
});

describe('the clock', () => {
	test('it changes zone when the flight lands, whatever the device says', () => {
		const device = { day: '2020-01-01', stamp: '2020-01-01T00:00' };
		const clock = (stamp: string, off: number): string =>
			tripClock(LEGS, instantOf(stamp, off), device).now;
		expect(clock('2027-01-02T02:00', 8)).toBe('2027-01-02T02:00');
		expect(clock('2027-01-02T18:15', 8)).toBe('2027-01-02T17:15');
		expect(clock('2027-01-11T00:30', 8)).toBe('2027-01-11T00:30');
		expect(clock('2027-01-11T08:40', 9)).toBe('2027-01-11T08:40');
	});

	test('next flight: by the instant it leaves, not by clock strings of two zones', () => {
		const next = (stamp: string, off: number): string | undefined =>
			nextFlight(LEGS, instantOf(stamp, off))?.id;
		expect(next('2027-01-10T23:30', 8)).toBe('sin-icn');
		expect(next('2027-01-11T00:30', 8)).toBe('sin-icn');
		expect(next('2027-01-11T01:09', 8)).toBe('sin-icn');
		expect(next('2027-01-11T01:10', 8)).toBe('icn-hnd');
		expect(live('2027-01-11T00:30', 8).flight?.id).toBe('sin-icn');
	});
});

describe('the next move', () => {
	const next = (stamp: string, off: number, legs: readonly Leg[] = LEGS): string | undefined =>
		nextMove(legs, instantOf(stamp, off))?.id;

	test('a train counts as much as a flight, until the minute it leaves', () => {
		expect(next('2026-12-23T10:00', 8)).toBe('to-chongqing');
		expect(next('2026-12-24T16:37', 8)).toBe('to-chongqing');
		expect(next('2026-12-24T16:38', 8)).toBe('ckg-cnx');
		expect(live('2026-12-23T10:00', 8)).toMatchObject({
			move: { id: 'to-chongqing' },
			flight: { id: 'ckg-cnx' },
		});
	});

	test('two trains in one day, one after the other', () => {
		expect(next('2026-12-22T12:00', 8)).toBe('to-furong');
		expect(next('2026-12-22T14:00', 8)).toBe('to-fenghuang');
	});

	test('a taxi or a walk is not a move; a bus is', () => {
		const taxi = train('taxi', '2026-12-23T12:00', undefined, { mode: 'DiDi' });
		const bus = train('bus', '2026-12-23T18:00', '2026-12-23T21:00', { mode: 'Bus' });
		expect(next('2026-12-23T10:00', 8, [taxi, ...LEGS])).toBe('to-chongqing');
		expect(next('2026-12-23T10:00', 8, [taxi, bus, ...LEGS])).toBe('bus');
	});

	test('one with no time counts until its day is over; after the last there is none', () => {
		const legs = [train('untimed', '2026-12-23'), stay('bed', 'x', '2026-12-22', '2026-12-26')];
		expect(next('2026-12-23T23:59', 8, legs)).toBe('untimed');
		expect(next('2026-12-24T00:00', 8, legs)).toBeUndefined();
	});
});

describe('a travel day, in order', () => {
	test('checkout, train, bed; each step is done in turn', () => {
		expect(plan(live('2026-12-24T08:30', 8))).toEqual([
			'leave fenghuang',
			'move to-chongqing',
			'bed chongqing-1',
		]);
		expect(plan(live('2026-12-24T13:00', 8))).toEqual([
			'(leave fenghuang)',
			'move to-chongqing',
			'bed chongqing-1',
		]);
		expect(plan(live('2026-12-24T17:00', 8))).toEqual([
			'(leave fenghuang)',
			'move to-chongqing*',
			'bed chongqing-1',
		]);
		const night = live('2026-12-24T21:00', 8);
		expect(plan(night)).toEqual(['(leave fenghuang)', '(move to-chongqing)', '(bed chongqing-1)']);
		expect([night.stay?.id, night.cities]).toEqual(['chongqing-1', ['chongqing']]);
		const morning = live('2026-12-24T08:30', 8);
		expect([morning.stay?.id, morning.cities, morning.nextStay?.id]).toEqual([
			'fenghuang',
			['fenghuang'],
			'chongqing-1',
		]);
	});

	test('another day shows the whole day in the same order, nothing done', () => {
		const m = whole('2026-12-24');
		expect(plan(m)).toEqual(['leave fenghuang', 'move to-chongqing', 'bed chongqing-1']);
		expect(m.stays.map((s) => s.id)).toEqual(['fenghuang', 'chongqing-1']);
		expect(plan(whole('2026-12-22'))).toEqual([
			'leave zjj-2',
			'move to-furong',
			'move to-fenghuang',
			'bed fenghuang',
		]);
		expect(plan(whole('2026-12-23'))).toEqual([]);
	});

	test('between two trains the first is done and the second is next', () => {
		expect(plan(live('2026-12-22T15:00', 8))).toEqual([
			'(leave zjj-2)',
			'(move to-furong)',
			'move to-fenghuang',
			'bed fenghuang',
		]);
	});

	test('a ticket before checkout comes first', () => {
		const legs = [...LEGS, { id: 'cable-car', type: 'ticket', start: '2026-12-20T08:00' }];
		expect(plan(whole('2026-12-20', legs))).toEqual(['move cable-car', 'leave zjj-1', 'bed zjj-2']);
	});

	test('a night on the train: the next bed is tomorrow, and the train is still there after midnight', () => {
		const m = whole('2026-12-16');
		expect(plan(m)).toEqual(['leave beijing', 'move night-train', 'bed xian']);
		expect(m.steps.at(-1)?.day).toBe('2026-12-17');
		expect(plan(live('2026-12-17T00:10', 8))).toEqual(['move night-train*', 'bed xian']);
		expect(plan(whole('2026-12-17'))).toEqual(['move night-train', 'bed xian']);
	});

	test('a layover day and the red-eye after midnight', () => {
		expect(plan(whole('2027-01-10'))).toEqual(['leave bangkok', 'move bkk-sin', 'bed layover']);
		expect(plan(live('2027-01-11T00:30', 8))).toEqual([
			'leave layover',
			'move sin-icn',
			'bed seoul',
		]);
		expect(live('2027-01-11T00:30', 8)).toMatchObject({ country: 'singapore' });
	});

	test('a flight that lands after midnight', () => {
		expect(plan(whole('2027-01-20'))).toEqual(['leave seoul', 'move icn-hnd', 'bed tokyo']);
		expect(plan(live('2027-01-21T00:10', 9))).toEqual(['move icn-hnd*', 'bed tokyo']);
	});

	test('leaving with nowhere booked next, and an ordinary day', () => {
		const legs = [
			stay('a', 'a', '2026-12-10', '2026-12-12', { checkOut: '12:00' }),
			...LEGS.slice(3, 5),
		];
		expect(plan(whole('2026-12-12', legs))).toEqual(['leave a']);
		expect(plan(whole('2026-12-11', legs))).toEqual([]);
		expect(whole('2026-12-14', legs).stay).toBeNull();
	});
});

describe('stayName', () => {
	const name = (title: string, city: string): string => stayName({ type: 'stay', title, city });
	test('the city, on whichever side of the dot it is', () => {
		expect(name('Shanghai · Dayin hostel', 'shanghai')).toBe('Shanghai');
		expect(name('Fenghuang Some House · Fenghuang (Old Bridge)', 'fenghuang')).toBe('Fenghuang');
		expect(name('Some Cafe · Chongqing', 'chongqing')).toBe('Chongqing');
		expect(name("Xi'an · Some Hostel", 'xian')).toBe("Xi'an");
		expect(name('Some Hostel · Chiang Mai', 'chiang-mai')).toBe('Chiang Mai');
		expect(name('São Paulo · a flat', 'sao-paulo')).toBe('São Paulo');
	});
	test('a title with no city in it stays as it is', () => {
		expect(name('Kansai base', 'kyoto')).toBe('Kansai base');
		expect(stayName(null)).toBe('Stay');
	});
});
