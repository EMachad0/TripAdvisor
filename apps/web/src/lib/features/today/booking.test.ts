import { describe, expect, it } from 'vitest';
import type { TripLeg } from '../trip/types.ts';
import {
	bookingList,
	bookingRows,
	bookingTarget,
	firstRows,
	legItems,
	peakOf,
	placeItems,
	skippedCityIds,
} from './booking.ts';
import { todayPlaces } from './model.ts';
import type { TodayPlace } from './model.ts';

const stay = (
	id: string,
	start: string,
	end: string,
	status = 'planned',
	extra: Partial<TripLeg> = {},
): TripLeg => ({
	id,
	type: 'stay',
	country: 'china',
	city: id,
	title: id,
	start,
	end,
	status,
	...extra,
});

const place = (id: string, over: Partial<TodayPlace> = {}): TodayPlace =>
	({
		id,
		name: id,
		city: 'shanghai',
		cityName: 'Shanghai',
		country: 'china',
		days: [],
		verdict: 'must',
		booking: { level: 'required', lead_days: 3, badge: null, links: [] },
		...over,
	}) as TodayPlace;

describe('legItems', () => {
	it('lists a stay with no bed, due a week before check-in', () => {
		const [x] = legItems([stay('beijing', '2026-12-13', '2026-12-16')], '2026-11-25');
		expect(x).toMatchObject({ kind: 'bed', by: '2026-12-06', tone: 'later' });
		expect(x?.detail).toContain('3 nights');
	});

	it('leaves out booked, on-the-day and zero-night stays, and stays already over', () => {
		const legs = [
			stay('a', '2026-12-06', '2026-12-09', 'booked'),
			stay('b', '2027-01-10', '2027-01-10', 'planned'),
			stay('c', '2026-12-01', '2026-12-04', 'onday'),
			stay('d', '2026-11-01', '2026-11-05'),
		];
		expect(legItems(legs, '2026-11-25')).toEqual([]);
	});

	it('asks a month ahead when a night falls on New Year’s Eve', () => {
		const ckg = stay('chongqing', '2026-12-26', '2027-01-02');
		expect(peakOf(ckg)).toBe('New Year’s Eve');
		expect(legItems([ckg], '2026-11-25')[0]).toMatchObject({ by: '2026-11-26', tone: 'soon' });
	});

	it('does not count the checkout day as a night', () => {
		expect(peakOf(stay('x', '2026-12-28', '2026-12-31'))).toBeNull();
	});

	it('Lunar New Year is a peak only where it is celebrated', () => {
		expect(
			peakOf(stay('hk', '2027-02-05', '2027-02-09', 'planned', { country: 'hong-kong' })),
		).toBe('Lunar New Year');
		expect(
			peakOf(stay('kyoto', '2027-02-02', '2027-02-05', 'planned', { country: 'japan' })),
		).toBeNull();
	});

	it('warns loudly when check-in is days away and nothing is booked', () => {
		expect(legItems([stay('x', '2026-12-09', '2026-12-11', 'tbd')], '2026-12-08')[0]).toMatchObject(
			{
				tone: 'late',
				label: 'Check-in tomorrow: no bed yet',
			},
		);
	});

	it('a stay you are in with no bed counts from tonight', () => {
		expect(legItems([stay('x', '2026-12-09', '2026-12-12')], '2026-12-10')[0]?.label).toBe(
			'Tonight: no bed booked',
		);
	});

	it('lists a flight not bought, three weeks ahead', () => {
		const fl: TripLeg = {
			id: 'home',
			type: 'flight',
			status: 'tbd',
			from: 'HKG',
			to: 'GRU',
			start: '2027-02-09',
		};
		expect(legItems([fl], '2026-11-25')[0]).toMatchObject({ kind: 'flight', by: '2027-01-19' });
	});

	it('lists a train or ticket leg still to book, and drops it once it is booked', () => {
		const train: TripLeg = {
			id: 'g12',
			type: 'transport',
			status: 'planned',
			title: 'Train G12 Shanghai → Beijing',
			start: '2026-12-13T10:00',
			place: 'fuxing',
		};
		expect(legItems([train], '2026-11-25')[0]).toMatchObject({
			kind: 'move',
			by: '2026-12-06',
			legId: 'g12',
			placeId: 'fuxing',
			title: 'Not booked: Train G12 Shanghai → Beijing',
		});
		expect(legItems([{ ...train, status: 'booked' }], '2026-11-25')).toEqual([]);
		// a transfer with nothing to book (an Uber on the day), or with no status, is never listed
		expect(legItems([{ ...train, status: 'onday' }], '2026-11-25')).toEqual([]);
		expect(legItems([{ id: 'x', type: 'transport', start: '2026-12-13' }], '2026-11-25')).toEqual(
			[],
		);
	});

	it('every leg row links to its leg, and to the card the leg names', () => {
		const [x] = legItems(
			[stay('shanghai', '2026-12-06', '2026-12-09', 'planned', { place: 'dayin' })],
			'2026-11-25',
		);
		expect(x).toMatchObject({ legId: 'shanghai', placeId: 'dayin' });
		expect(legItems([stay('beijing', '2026-12-13', '2026-12-16')], '2026-11-25')[0]).toMatchObject({
			legId: 'beijing',
			placeId: null,
		});
	});
});

describe('placeItems', () => {
	const legs = [stay('shanghai', '2026-12-06', '2026-12-09')];

	it('a pick is due its lead days before the first day in its city', () => {
		expect(placeItems([place('yu')], legs, '2026-11-25')[0]).toMatchObject({
			by: '2026-12-03',
			on: '2026-12-06',
		});
	});

	it('a fixed deadline wins, and a card not called yet still shows when it has one', () => {
		const disney = place('disney', {
			verdict: null,
			booking: { level: 'recommended', deadline: '2026-11-27', badge: null, links: [] },
		});
		expect(placeItems([disney], legs, '2026-11-25')[0]).toMatchObject({
			by: '2026-11-27',
			tone: 'soon',
			optional: true,
		});
	});

	it('leaves out skipped, visited, uncalled without a deadline, and cities off the route', () => {
		const xs = [
			place('skip', { verdict: 'skip' }),
			place('seen'),
			place('none', { verdict: null }),
			place('far', { city: 'harbin' }),
			place('free', { booking: { level: 'none', badge: null, links: [] } }),
		];
		expect(placeItems(xs, legs, '2026-11-25', { visited: new Set(['seen']) })).toEqual([]);
	});

	it('a card leaves when a booked leg names it, with no second edit, and returns if that is undone', () => {
		const train: TripLeg = {
			id: 'g12',
			type: 'transport',
			status: 'booked',
			start: '2026-12-13T10:00',
			place: 'fuxing',
		};
		const fuxing = place('fuxing');
		expect(placeItems([fuxing], legs, '2026-11-25')).toHaveLength(1);
		expect(placeItems([fuxing], [...legs, train], '2026-11-25')).toEqual([]);
		// The leg is still to book: its own row stands for the card (legItems), the card row stays out.
		expect(placeItems([fuxing], [...legs, { ...train, status: 'planned' }], '2026-11-25')).toEqual(
			[],
		);
		expect(
			bookingList({
				legs: [...legs, { ...train, status: 'planned' }],
				places: [fuxing],
				today: '2026-11-25',
			}).filter((x) => x.placeId === 'fuxing'),
		).toMatchObject([{ kind: 'move', legId: 'g12' }]);
	});

	it('a stay card leaves once every stay in its city has a bed, and points at the stay it would fill', () => {
		const hostel = place('dayin', { category: 'stay' });
		const other = place('other-hostel', { category: 'stay', verdict: 'maybe' });
		expect(placeItems([hostel, other], legs, '2026-11-25')).toMatchObject([
			{ id: 'dayin', legId: 'shanghai' },
			{ id: 'other-hostel', legId: 'shanghai' },
		]);
		const booked = [stay('shanghai', '2026-12-06', '2026-12-09', 'booked', { place: 'dayin' })];
		expect(placeItems([hostel, other], booked, '2026-11-25')).toEqual([]);
		// a second, unbooked stay in the same city keeps the other candidates on the list
		const again = [...booked, stay('shanghai', '2026-12-11', '2026-12-13')];
		expect(placeItems([hostel, other], again, '2026-11-25').map((x) => x.id)).toEqual([
			'other-hostel',
		]);
	});

	it('a stay card is due from the first night without a bed, not from the booked nights before it', () => {
		const legs = [
			stay('first', '2026-12-24', '2026-12-28', 'booked', { city: 'chongqing', place: 'cafe' }),
			stay('second', '2026-12-28', '2027-01-02', 'planned', { city: 'chongqing' }),
		];
		const other = place('other-hostel', { category: 'stay', city: 'chongqing' });
		expect(placeItems([other], legs, '2026-12-23')).toMatchObject([
			{ legId: 'second', on: '2026-12-28', by: '2026-12-25' },
		]);
		// already in the nights without one: from today
		expect(placeItems([other], legs, '2026-12-29')[0]?.on).toBe('2026-12-29');
	});

	// The owner: "Things that are skipped should not appear in Book ahead, and that should be automatic if I change
	// the state on the cards." The list is computed from the calls the cards write (the latest swipe per card), with
	// no copy of its own, so a call changed on a card changes the list.
	it('follows the call on the card: Skip removes the row, Maybe or Must brings it back', () => {
		const cards = [place('arcane'), place('yu')].map((p) => ({ ...p, verdict: undefined }));
		const list = (verdicts: Record<string, 'must' | 'maybe' | 'skip'>): string[] =>
			bookingList({
				legs,
				places: todayPlaces(cards as never, verdicts, {}, {}),
				today: '2026-11-25',
			}).flatMap((x) => (x.kind === 'place' ? [x.id] : []));
		expect(list({ arcane: 'must', yu: 'maybe' })).toEqual(['arcane', 'yu']);
		expect(list({ arcane: 'skip', yu: 'maybe' })).toEqual(['yu']);
		expect(list({ arcane: 'maybe', yu: 'maybe' })).toEqual(['arcane', 'yu']);
	});

	it('a card not called yet leaves when its city card is skipped; a card you called stays', () => {
		const lottery = place('lottery', {
			verdict: null,
			booking: { level: 'required', deadline: '2026-11-27', badge: null, links: [] },
		});
		const picked = place('picked');
		const skippedCities = skippedCityIds({ shanghai: 'skip', beijing: 'must' });
		expect([...skippedCities]).toEqual(['shanghai']);
		expect(placeItems([lottery, picked], legs, '2026-11-25').map((x) => x.id)).toEqual([
			'lottery',
			'picked',
		]);
		expect(
			placeItems([lottery, picked], legs, '2026-11-25', { skippedCities }).map((x) => x.id),
		).toEqual(['picked']);
	});

	it('a dated card uses its first day inside the stay', () => {
		const ev = place('ev', { days: [{ from: '2026-12-08', to: '2026-12-08' }] });
		expect(placeItems([ev], legs, '2026-11-25')[0]?.on).toBe('2026-12-08');
		const off = place('off', { days: [{ from: '2026-12-20', to: '2026-12-21' }] });
		expect(placeItems([off], legs, '2026-11-25')).toEqual([]);
	});
});

describe('bookingList', () => {
	it('sorts everything by book-by day', () => {
		const xs = bookingList({
			legs: [
				stay('shanghai', '2026-12-06', '2026-12-09'),
				stay('beijing', '2026-12-13', '2026-12-16'),
			],
			places: [place('yu')],
			today: '2026-11-25',
		});
		expect(xs.map((x) => x.id)).toEqual(['shanghai', 'yu', 'beijing']);
	});

	it('a place row links to its card', () => {
		const [x] = placeItems(
			[place('yu')],
			[stay('shanghai', '2026-12-06', '2026-12-09')],
			'2026-11-25',
		);
		expect(x).toMatchObject({ placeId: 'yu', legId: null });
	});
});

describe('bookingRows', () => {
	const TODAY = '2026-12-23';
	const rows = (legs: TripLeg[], places: TodayPlace[]) =>
		bookingRows(bookingList({ legs, places, today: TODAY }), TODAY);
	const hostel = (id: string, city: string, over: Partial<TodayPlace> = {}): TodayPlace =>
		place(id, { category: 'stay', city, ...over });
	const recommended = (id: string, lead: number): TodayPlace =>
		place(id, {
			city: 'chongqing',
			booking: { level: 'recommended', lead_days: lead, badge: null, links: [] },
		});

	it('one row per missing bed, with its own candidates folded inside', () => {
		const out = rows(
			[
				stay('booked', '2026-12-24', '2026-12-28', 'booked', { city: 'chongqing' }),
				stay('chongqing', '2026-12-28', '2027-01-02'),
				stay('bangkok', '2027-01-06', '2027-01-10', 'planned', { country: 'thailand' }),
			],
			[hostel('a', 'chongqing'), hostel('b', 'bangkok'), hostel('c', 'chongqing')],
		);
		expect(out.map((x) => [x.id, x.options.map((o) => o.id)])).toEqual([
			['chongqing', ['a', 'c']],
			['bangkok', ['b']],
		]);
	});

	it('a candidate whose own closing day is this week keeps its row', () => {
		const closes = (deadline: string): TodayPlace =>
			hostel('deal', 'bangkok', {
				booking: { level: 'recommended', deadline, badge: null, links: [] },
			});
		const legs = [stay('bangkok', '2027-01-06', '2027-01-10', 'planned', { country: 'thailand' })];
		expect(rows(legs, [closes('2026-12-26')]).map((x) => [x.id, x.pressing])).toEqual([
			['deal', true],
			['bangkok', false],
		]);
		expect(rows(legs, [closes('2027-01-04')]).map((x) => x.id)).toEqual(['bangkok']);
	});

	it('what cannot wait comes first, then required before recommended', () => {
		const out = rows(
			[
				stay('chongqing', '2026-12-28', '2027-01-02'),
				stay('bangkok', '2027-01-02', '2027-01-04', 'planned', { country: 'thailand' }),
			],
			[
				recommended('cafe', 30),
				place('museum', {
					city: 'bangkok',
					booking: { level: 'required', lead_days: 40, badge: null, links: [] },
				}),
			],
		);
		expect(out.map((x) => x.id)).toEqual(['chongqing', 'museum', 'bangkok', 'cafe']);
	});

	it('a phone shows three rows, or every one that cannot wait', () => {
		const week = ['24', '25', '26', '27'].map((d) =>
			stay(`n${d}`, `2026-12-${d}`, `2026-12-${String(Number(d) + 1)}`),
		);
		expect(firstRows(rows(week, []))).toBe(4);
		expect(firstRows(rows(week.slice(0, 1), []))).toBe(3);
	});
});

describe('bookingTarget', () => {
	const legs = [stay('shanghai', '2026-12-06', '2026-12-09')];

	it('a leg row records the booking on that leg', () => {
		const [bed] = legItems(legs, '2026-11-25');
		expect(bed && bookingTarget(bed, null, '2026-11-30')).toEqual({
			id: 'shanghai',
			preset: { status: 'booked', bookedOn: '2026-11-30' },
		});
	});

	it('a stay card records the booking on the stay it fills, naming the card', () => {
		const hostel = place('dayin', { category: 'stay' });
		const [row] = placeItems([hostel], legs, '2026-11-25');
		expect(row && bookingTarget(row, hostel, '2026-11-30')).toEqual({
			id: 'shanghai',
			preset: { status: 'booked', bookedOn: '2026-11-30', place: 'dayin' },
		});
	});

	it('any other card becomes a new booked ticket leg on its visit day', () => {
		const yu = place('yu', { name: 'Yu Garden' });
		const [row] = placeItems([yu], legs, '2026-11-25');
		expect(row && bookingTarget(row, yu, '2026-11-30')).toEqual({
			id: null,
			preset: {
				status: 'booked',
				bookedOn: '2026-11-30',
				type: 'ticket',
				title: 'Yu Garden',
				startDate: '2026-12-06',
				place: 'yu',
			},
		});
	});
});
