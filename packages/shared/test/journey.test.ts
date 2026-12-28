// The trip as one line of stops: the itinerary's stays decide, the route plan fills the nights still open. The legs
// are made up; their shapes (two beds in one city, a night train, a layover, a way back) are the trip's.
import { describe, expect, test } from 'vitest';
import { instantOf, journey, type JourneyPlan, type Leg } from '../src/trip.ts';

const stay = (country: string, city: string, start: string, end: string, id = city): Leg => ({
	id,
	type: 'stay',
	country,
	city,
	title: `${id} hostel`,
	start,
	end,
});
const ride = (id: string, start: string, end: string, o: Partial<Leg> = {}): Leg => ({
	id,
	type: 'transport',
	mode: 'train',
	title: id,
	start,
	end,
	...o,
});
const fly = (from: string, to: string, start: string, end: string): Leg => ({
	id: `${from}-${to}`,
	type: 'flight',
	from,
	to,
	start,
	end,
});
const plan = (
	country: string,
	from: string,
	to: string,
	...stops: [area: string, nights: number | null, cities?: string[]][]
): JourneyPlan => ({
	country,
	from,
	to,
	stops: stops.map(([area, nights, cities]) => ({ area, nights, cities: cities ?? [area] })),
});
const at = (stamp: string, offset = 8): number => instantOf(stamp, offset);
const line = (j: ReturnType<typeof journey>): string[] =>
	j.stops.map((s) => `${s.id} ${s.start ?? '?'} ${String(s.nights)} ${s.source} ${s.state}`);

describe('stays decide', () => {
	const legs = [
		stay('china', 'beijing', '2026-12-13', '2026-12-16'),
		ride('to-xian', '2026-12-16T20:29', '2026-12-17T08:23'),
		stay('china', 'xian', '2026-12-16', '2026-12-18'),
		ride('to-chongqing', '2026-12-18T10:00', '2026-12-18T14:00'),
		stay('china', 'chongqing', '2026-12-18', '2026-12-20', 'cq-1'),
		stay('china', 'chongqing', '2026-12-20', '2026-12-23', 'cq-2'),
	];

	test('cities, order and dates come from the stays; a plan city with no open nights is left out', () => {
		const j = journey(
			legs,
			[plan('china', '2026-12-13', '2026-12-23', ['harbin', 4], ['chongqing', 9], ['beijing', 1])],
			at('2026-12-17T12:00'),
		);
		expect(line(j)).toEqual([
			'china/beijing 2026-12-13 3 stay past',
			'china/xian 2026-12-16 2 stay here',
			'china/chongqing 2026-12-18 5 stay ahead',
		]);
		expect(j.phase).toBe('during');
		expect(j.next?.city).toBe('chongqing');
	});

	test('two stays in one city are one stop', () => {
		const cq = journey(legs, [], at('2026-12-21T12:00')).here;
		expect(cq?.stays.map((l) => l.id)).toEqual(['cq-1', 'cq-2']);
		expect([cq?.start, cq?.end, cq?.nights]).toEqual(['2026-12-18', '2026-12-23', 5]);
	});

	test('on a night train the traveler is between the two cities', () => {
		const j = journey(legs, [], at('2026-12-17T01:00'));
		expect(j.moving).toMatchObject({
			ride: { kind: 'train', overnight: true },
			from: { city: 'beijing', state: 'past' },
			to: { city: 'xian', state: 'ahead' },
		});
		expect(j.here).toBeNull();
	});

	test('coming back to a city is a new stop, and to a country a new run', () => {
		const back = journey(
			[
				stay('japan', 'tokyo', '2027-01-10', '2027-01-13'),
				ride('a', '2027-01-13T09:00', '2027-01-13T12:00'),
				stay('japan', 'kyoto', '2027-01-13', '2027-01-15'),
				ride('b', '2027-01-15T09:00', '2027-01-15T12:00'),
				stay('japan', 'tokyo', '2027-01-15', '2027-01-16', 'tokyo-2'),
				fly('HND', 'ICN', '2027-01-16T09:00', '2027-01-16T11:30'),
				stay('south-korea', 'seoul', '2027-01-16', '2027-01-20'),
				fly('ICN', 'KIX', '2027-01-20T09:00', '2027-01-20T11:00'),
				stay('japan', 'osaka', '2027-01-20', '2027-01-22'),
			],
			[],
			at('2027-01-15T18:00', 9),
		);
		expect(back.stops.map((s) => [s.id, s.state])).toEqual([
			['japan/tokyo', 'past'],
			['japan/kyoto', 'past'],
			['japan/tokyo~2', 'here'],
			['south-korea/seoul', 'ahead'],
			['japan/osaka', 'ahead'],
		]);
		expect(back.runs.map((r) => r.id)).toEqual(['japan', 'south-korea', 'japan~2']);
	});

	test('a layover is a stop of no nights in its own country', () => {
		const j = journey(
			[
				stay('thailand', 'bangkok', '2027-01-06', '2027-01-10'),
				fly('BKK', 'SIN', '2027-01-10T12:00', '2027-01-10T15:35'),
				stay('singapore', 'singapore', '2027-01-10', '2027-01-10'),
				fly('SIN', 'ICN', '2027-01-10T23:30', '2027-01-11T07:00'),
				stay('south-korea', 'seoul', '2027-01-11', '2027-01-20'),
			],
			[],
			at('2027-01-08T12:00', 7),
		);
		expect(j.stops.map((s) => [s.city, s.nights])).toEqual([
			['bangkok', 4],
			['singapore', 0],
			['seoul', 9],
		]);
		expect(j.runs.map((r) => r.country)).toEqual(['thailand', 'singapore', 'south-korea']);
	});

	test('beds at home are not stops; before and after the trip say so', () => {
		const trip = [
			stay('brazil', 'sao-paulo', '2026-12-01', '2026-12-04'),
			fly('GRU', 'PVG', '2026-12-04T02:00', '2026-12-05T15:00'),
			stay('china', 'shanghai', '2026-12-05', '2026-12-10'),
			fly('PVG', 'GRU', '2026-12-10T12:00', '2026-12-11T06:00'),
		];
		const before = journey(trip, [], at('2026-12-02T12:00', -3));
		expect([before.phase, before.stops.length, before.next?.city]).toEqual([
			'before',
			1,
			'shanghai',
		]);
		const after = journey(trip, [], at('2026-12-15T12:00', -3));
		expect([after.phase, after.here, after.next, after.stops[0]?.state]).toEqual([
			'after',
			null,
			null,
			'past',
		]);
	});
});

describe('the plan fills what is open', () => {
	const china = plan(
		'china',
		'2026-12-06',
		'2027-01-02',
		['shanghai', 7],
		['fenghuang-area', 2, ['furongzhen', 'fenghuang']],
		['chengdu', 3],
		['chongqing', 9],
	);

	test('a country partly in the itinerary keeps the plan for the nights after its last stay', () => {
		const j = journey(
			[
				stay('china', 'shanghai', '2026-12-06', '2026-12-13'),
				stay('china', 'fenghuang', '2026-12-13', '2026-12-24'),
			],
			[china, plan('thailand', '2027-01-02', '2027-01-10', ['chiang-mai', null], ['bangkok', 4])],
			at('2026-12-23T10:00'),
		);
		expect(line(j)).toEqual([
			'china/shanghai 2026-12-06 7 stay past',
			'china/fenghuang 2026-12-13 11 stay here',
			'china/chengdu 2026-12-24 3 plan ahead',
			// nine nights planned, six left before the country ends
			'china/chongqing 2026-12-27 6 plan ahead',
			'thailand/chiang-mai 2027-01-02 null plan ahead',
			'thailand/bangkok ? 4 plan ahead',
		]);
		expect(j.runs.map((r) => [r.id, r.open])).toEqual([
			['china', 9],
			['thailand', 8],
		]);
	});

	test('with no stays at all the whole plan stands', () => {
		const j = journey([], [china], at('2026-11-01T10:00'));
		expect(j.phase).toBe('before');
		expect(j.stops.map((s) => [s.city, s.nights])).toEqual([
			['shanghai', 7],
			['fenghuang-area', 2],
			['chengdu', 3],
			['chongqing', 9],
		]);
	});

	test('no stays and no plan is no journey', () => {
		expect(journey([], [], at('2026-12-01T10:00'))).toMatchObject({ phase: 'none', stops: [] });
	});
});
