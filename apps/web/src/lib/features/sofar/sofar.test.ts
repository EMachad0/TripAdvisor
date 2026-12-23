// "So far" and the route map's trip side on the e2e content: made-up stays joined with the content's cities.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { instantOf } from '@atr/shared/trip';
import { layoutRouteModel } from '#lib/content/derive.js';
import type { ContentPlace } from '#lib/content/types.js';
import { locateCity, nameStop } from '#lib/features/routemap/cities.js';
import { rideShare, tripJourney, tripLegs } from '#lib/features/routemap/trip-legs.js';
import type { TripLeg } from '#lib/features/trip/types.js';
import { readContent } from '#lib/server/content.js';
import { duration, nightsText, story, straightKm } from './model.ts';

const ROOT = path.resolve(
	import.meta.dirname,
	'../../../../../../packages/migrate/fixtures/e2e/content',
);
const content = readContent({ root: ROOT, includeFixtures: true }).payload;
const { countries } = layoutRouteModel(content, null, { area: {}, place: {} });

const leg = (o: Partial<TripLeg> & Pick<TripLeg, 'id' | 'type' | 'start'>): TripLeg => ({
	title: o.id,
	...o,
});
const stay = (country: string, city: string, start: string, end: string): TripLeg =>
	leg({ id: `${city}-${start}`, type: 'stay', country, city, start, end });
const LEGS: TripLeg[] = [
	stay('china', 'shanghai', '2026-12-06', '2026-12-10'),
	leg({
		id: 'night',
		type: 'transport',
		mode: 'train',
		start: '2026-12-10T20:00',
		end: '2026-12-11T06:30',
		fromName: 'Shanghai',
		toName: 'Beijing South (北京南)',
	}),
	stay('china', 'beijing', '2026-12-10', '2026-12-14'),
	leg({
		id: 'fly',
		type: 'flight',
		from: 'PEK',
		to: 'SIN',
		start: '2026-12-14T09:00',
		end: '2026-12-14T15:00',
	}),
	stay('singapore', 'singapore', '2026-12-14', '2026-12-14'),
	leg({
		id: 'fly-2',
		type: 'flight',
		from: 'SIN',
		to: 'NRT',
		start: '2026-12-14T23:00',
		end: '2026-12-15T07:00',
	}),
	stay('japan', 'tokyo', '2026-12-15', '2026-12-20'),
];
const tell = (ms: number, visited: { id: string; at: string }[] = [], places = content.places) => {
	const c = { ...content, places };
	return story(tripJourney(LEGS, [], c, ms), countries, c, visited);
};
const total = (s: ReturnType<typeof tell>, key: string): string | undefined =>
	s.totals.find((t) => t.key === key)?.value;

describe('the story', () => {
	it('has a chapter per city slept in, the ride to each, and what is next, with nothing ticked', () => {
		const s = tell(instantOf('2026-12-12T12:00', 8));
		expect(s.accent).toBe('two cities in China');
		expect(s.chapters.map((c) => [c.name, c.nights, c.here, c.been.length])).toEqual([
			['Shanghai', 4, false, 0],
			['Beijing', 2, true, 0],
		]);
		expect(s.chapters[1]?.steps).toEqual([
			{
				id: 'night',
				kind: 'train',
				label: 'Night train',
				way: 'Shanghai → Beijing South',
				time: '10 h 30 min',
			},
		]);
		// the layover is part of the way, not a city
		expect(s.next?.name).toBe('Tokyo');
		expect(s.next?.steps.map((x) => x.label)).toEqual(['Plane', 'Layover in Singapore', 'Plane']);
		expect(['days', 'nights', 'cities', 'countries', 'trains'].map((k) => total(s, k))).toEqual([
			'7',
			'6',
			'2',
			'1',
			'1',
		]);
		expect(total(s, 'flights')).toBeUndefined();
	});

	it('makes sense before the trip, on a train and after it', () => {
		const before = tell(instantOf('2026-12-01T12:00', -3));
		expect([before.phase, before.title, before.chapters.length, before.totals.length]).toEqual([
			'before',
			'Soon',
			0,
			0,
		]);
		expect([before.next?.name, before.later.map((c) => c.name)]).toEqual([
			'Shanghai',
			['Beijing', 'Tokyo'],
		]);
		const moving = tell(instantOf('2026-12-10T23:00', 8));
		expect(moving.ride).toMatchObject({ from: 'Shanghai', to: 'Beijing' });
		expect(moving.chapters.map((c) => c.name)).toEqual(['Shanghai']);
		const after = tell(instantOf('2027-01-05T12:00', -3));
		expect([after.phase, after.chapters.length, after.next]).toEqual(['after', 3, null]);
		expect(total(after, 'days')).toBe('15');
	});

	it('shows ticked places in their city, but never a stay or a card tagged adult', () => {
		const base = content.places[0];
		if (!base) throw new Error('no places');
		const place = (id: string, o: Partial<ContentPlace> = {}): ContentPlace => ({
			...base,
			id,
			country: 'china',
			city: 'shanghai',
			category: 'sight',
			tags: [],
			...o,
		});
		const places = [
			place('bund'),
			place('hostel', { category: 'stay' }),
			place('late', { tags: ['adult'] }),
			// a day trip: a town with no bed goes with the stop of its day
			place('water-town', { city: 'suzhou' }),
		];
		const at = '2026-12-08';
		const s = tell(
			instantOf('2026-12-12T12:00', 8),
			[...places.map((p) => ({ id: p.id, at })), { id: 'gone', at }],
			places,
		);
		expect(s.chapters[0]?.been.map((p) => p.id)).toEqual(['bund', 'water-town']);
		expect(s.chapters[1]?.been).toEqual([]);
	});

	it('small parts', () => {
		expect(duration({ dep: 0, arr: 40 * 6e4 })).toBe('40 min');
		expect(duration({ dep: null, arr: 1 })).toBe('');
		expect(straightKm([{ lat: 0, lng: 0 }, null])).toBeNull();
		expect(
			straightKm([
				{ lat: 0, lng: 0 },
				{ lat: 0, lng: 10 },
			]),
		).toBe(1100);
		const c = tell(instantOf('2026-12-10T12:00', 8)).chapters[0];
		if (!c) throw new Error('no chapter');
		expect(nightsText({ ...c, nights: 0, here: true })).toBe('just arrived');
		expect(nightsText({ ...c, nights: null, here: false })).toBe('nights open');
	});
});

describe('the trip on the route map', () => {
	it('places every city slept in, from its places when it has no area card', () => {
		const base = content.places.find((p) => p.loc !== null);
		if (!base) throw new Error('no place with coordinates');
		const c = {
			...content,
			places: [
				{ ...base, id: 'a', country: 'china', city: 'nowhere', loc: { lat: 28, lng: 109 } },
			] as ContentPlace[],
		};
		expect(locateCity(c, 'china', 'nowhere')).toEqual({ lat: 28, lng: 109 });
		expect(locateCity(c, 'china', 'atlantis')).toBeNull();
		const bed = { ...stay('china', 'atlantis', '2026-12-01', '2026-12-02'), lat: 1, lng: 2 };
		expect(locateCity(c, 'china', 'atlantis', { stays: [bed as TripLeg] })).toEqual({
			lat: 1,
			lng: 2,
		});
	});

	it('counts stops across countries, says how each was reached, and lists a country the config lacks', () => {
		const j = tripJourney(LEGS, countries, content, instantOf('2026-12-12T12:00', 8));
		const legs = tripLegs(j, countries, content);
		const slept = legs.flatMap((l) => l.stops).filter((s) => s.source === 'stay');
		expect(slept.map((s) => [s.name, s.state, s.arrive, s.located])).toEqual([
			['Shanghai', 'past', null, true],
			['Beijing', 'here', 'train', true],
			['Singapore', 'ahead', 'plane', true],
			['Tokyo', 'ahead', 'plane', true],
		]);
		expect(legs.flatMap((l) => l.stops).map((s) => s.n)).toEqual(
			legs.flatMap((l) => l.stops).map((_, i) => i + 1),
		);
		const away = [stay('vietnam', 'hanoi', '2026-12-06', '2026-12-10')];
		const [only] = tripLegs(
			tripJourney(away, [], content, instantOf('2026-12-07T12:00', 7)),
			countries,
			content,
		);
		expect([only?.id, only?.stops[0]?.name]).toEqual(['vietnam', 'Hanoi']);
	});

	it('names a stay that covers two towns, and knows how far a ride has come', () => {
		expect(nameStop(content, { country: 'japan', cities: ['kyoto', 'osaka'], stays: [] })).toBe(
			'Kyoto & Osaka',
		);
		expect(rideShare({ dep: 0, arr: 100 }, 25)).toBe(0.25);
		expect(rideShare({ dep: null, arr: 100 }, 25)).toBe(0.5);
	});
});
