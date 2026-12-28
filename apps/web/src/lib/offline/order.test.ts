import { expect, test } from 'vitest';
import type { ContentPayload } from '#lib/content/types.js';
import { tripJourney } from '../features/routemap/trip-legs';
import type { TripLeg } from '../features/trip/types';
import { nearestFirst } from './order';
import { planDownload } from './plan';

const stay = (country: string, city: string, start: string, end: string): TripLeg => ({
	id: city,
	type: 'stay',
	country,
	city,
	start: `${start}T12:00`,
	end,
});
const legs = [
	stay('china', 'shanghai', '2026-12-06', '2026-12-12'),
	stay('china', 'beijing', '2026-12-12', '2026-12-18'),
	stay('china', 'harbin', '2026-12-18', '2026-12-22'),
	stay('korea', 'seoul', '2026-12-22', '2026-12-28'),
];
const place = (country: string, city: string) => ({ id: `in-${city}`, country, city });
const cards = {
	places: [
		place('china', 'shanghai'),
		place('china', 'xian'),
		place('japan', 'tokyo'),
		place('korea', 'seoul'),
		place('china', 'harbin'),
		place('china', 'beijing'),
	],
	areas: [{ id: 'beijing', country: 'china', cities: ['beijing'] }],
} as unknown as Pick<ContentPayload, 'places' | 'areas'>;

const order = (day: string): string[] => {
	const journey = tripJourney(legs, [], cards, Date.parse(`${day}T06:00:00Z`));
	const manifest = {
		pages: [...cards.places.map((p) => `/place/${p.id}`), '/area/beijing'],
		files: ['/media/in-beijing/x-1280.webp', '/map/in-beijing.webp', '/assets/atr.css'],
		tags: {},
		each: { page: 0, map: 0, photo: 0 },
	};
	const rank = nearestFirst(cards, journey);
	return planDownload(manifest, new Map(), { rank }).fetch.map((i) => i.url);
};

test('the city of now with its maps and photos, the next stops, their countries, the rest, the cities left', () => {
	expect(order('2026-12-15')).toEqual([
		'/assets/atr.css',
		'/place/in-beijing',
		'/area/beijing',
		'/map/in-beijing.webp',
		'/media/in-beijing/x-1280.webp',
		'/place/in-harbin',
		'/place/in-seoul',
		'/place/in-xian',
		'/place/in-tokyo',
		'/place/in-shanghai',
	]);
});

test('before the trip it follows the itinerary from its first stop', () => {
	const pages = order('2026-11-20').filter((u) => u.startsWith('/place/'));
	expect(pages.slice(0, 4)).toEqual([
		'/place/in-shanghai',
		'/place/in-beijing',
		'/place/in-harbin',
		'/place/in-seoul',
	]);
});
