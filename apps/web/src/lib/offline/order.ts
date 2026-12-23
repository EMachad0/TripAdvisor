// The order of the download: the city the traveler is in, then the next stops of the itinerary, then other cards of
// those countries, then the rest, and places already left last. Within a stop the pages come before the maps and the
// photos. Pure, tested in order.test.ts.
import type { ContentPayload } from '../content/types.ts';
import type { TripJourney } from '../features/routemap/trip-legs.ts';
import type { PlanItem } from './plan.ts';

type Cards = Pick<ContentPayload, 'places' | 'areas'>;

export function nearestFirst(cards: Cards, journey: TripJourney): (item: PlanItem) => number {
	const to = journey.moving?.to ?? null;
	const ahead = [
		...(to === null ? [] : [to]),
		...journey.stops.filter((s) => s.state === 'here'),
		...journey.stops.filter((s) => s.state === 'ahead' && s !== to),
	];
	const cities = new Map<string, number>();
	const countries = new Map<string, number>();
	for (const [i, s] of ahead.entries()) {
		for (const c of [s.city, ...s.cities])
			if (!cities.has(`${s.country}/${c}`)) cities.set(`${s.country}/${c}`, i);
		if (!countries.has(s.country)) countries.set(s.country, ahead.length + countries.size);
	}
	const elsewhere = ahead.length + countries.size;
	const left = new Set(
		journey.stops
			.filter((s) => s.state === 'past')
			.flatMap((s) => [s.city, ...s.cities].map((c) => `${s.country}/${c}`)),
	);
	const near = (country: string, ids: readonly string[]): number => {
		const keys = ids.map((c) => `${country}/${c}`);
		const stops = keys.map((k) => cities.get(k)).filter((n) => n !== undefined);
		if (stops.length > 0) return Math.min(...stops);
		if (keys.some((k) => left.has(k))) return elsewhere + 1;
		return countries.get(country) ?? elsewhere;
	};

	const places = new Map(cards.places.map((p) => [p.id, near(p.country, [p.city])]));
	const areas = new Map(cards.areas.map((a) => [a.id, near(a.country, [a.id, ...a.cities])]));
	/** Area photos are kept by country: as near as the nearest area there. */
	const areaPhotos = new Map<string, number>();
	for (const a of cards.areas) {
		const n = areas.get(a.id) ?? elsewhere;
		areaPhotos.set(a.country, Math.min(n, areaPhotos.get(a.country) ?? n));
	}

	const stopOf = (url: string): number => {
		const [, kind = '', raw = ''] = url.split('/');
		const id = decodeURIComponent(raw.replace(/\.webp$/, ''));
		if (kind === 'place' || kind === 'media' || kind === 'map') return places.get(id) ?? elsewhere;
		if (kind === 'area' || kind === 'area-map') return areas.get(id) ?? elsewhere;
		if (kind === 'area-media') return areaPhotos.get(id) ?? elsewhere;
		// Styles and the route map belong to every screen.
		return -1;
	};
	const within = { style: 0, page: 1, map: 2, photo: 3 };
	return (item) => stopOf(item.url) * 4 + within[item.kind];
}
