// The trip as the route map draws it: the journey (@atr/shared/trip journey.ts: the itinerary's stays, then the plan's
// cities in the nights with no stay yet) joined with what the app knows about each city. Pure.
import { COUNTRIES } from '@atr/shared/schema/enums';
import {
	diffDays,
	journey,
	type Journey,
	type JourneyPlan,
	type JourneyStop,
} from '@atr/shared/trip';
import type { LongHaul } from '@atr/shared/routemodel';
import type { ContentPayload, RouteModelLeg } from '#lib/content/types.js';
import type { TripLeg } from '#lib/features/trip/types.js';
import { areaOf, locateCity, nameStop } from './cities.ts';
import type { Leg, LegStop, OtherCity } from './model.ts';

export type TripJourney = Journey<TripLeg>;
export type TripStop = JourneyStop<TripLeg>;

/** The saved route plan as the journey reads it: each stop with the cities its area covers. */
export const planOf = (
	countries: readonly RouteModelLeg[],
	content: Pick<ContentPayload, 'areas'>,
): JourneyPlan[] =>
	countries.map((c) => ({
		country: c.id,
		from: c.from,
		to: c.to,
		stops: c.stops.map((s) => {
			const area = content.areas.find((a) => a.country === c.id && a.id === s.area);
			return {
				area: s.area,
				cities: area !== undefined && area.cities.length > 0 ? area.cities : [s.area],
				nights: s.nights,
			};
		}),
	}));

export const tripJourney = (
	legs: readonly TripLeg[],
	countries: readonly RouteModelLeg[],
	content: Pick<ContentPayload, 'areas'>,
	ms: number,
): TripJourney => journey(legs, planOf(countries, content), ms);

/** A country the itinerary goes to that the config does not list. */
function unplanned(id: string, from: string, to: string): RouteModelLeg {
	const known = Object.entries(COUNTRIES).find(([k]) => k === id)?.[1];
	return {
		id,
		name: known?.name ?? id,
		flag: known?.flag ?? '',
		n: 0,
		from,
		to,
		nights: diffDays(from, to),
		source: 'none',
		ts: null,
		stops: [],
		planned: 0,
		unset: 0,
		status: 'empty',
		notes: '',
		seed: [],
		cities: [],
	};
}

/** The journey's countries with their stops, ready for the map and the list beside it. */
export function tripLegs(
	j: TripJourney,
	countries: readonly RouteModelLeg[],
	content: Pick<ContentPayload, 'areas' | 'places' | 'hubs'>,
): Leg[] {
	let n = 0;
	return j.runs.map((run, at): Leg => {
		const c =
			countries.find((x) => x.id === run.country) ?? unplanned(run.country, run.from, run.to);
		const stops = run.stops.map((s, i): LegStop => {
			const area =
				s.source === 'plan' ? s.city : (areaOf(content.areas, s.country, s.city)?.id ?? s.city);
			const planned = c.stops.find((x) => x.area === area);
			const city = c.cities.find((x) => x.area === area);
			const pos =
				s.source === 'plan' && planned !== undefined
					? planned
					: locateCity(content, s.country, s.city, { stops: c.cities, stays: s.stays });
			const lat = pos?.lat ?? null;
			const lng = pos?.lng ?? null;
			const located = lat !== null && lng !== null;
			return {
				area,
				name: s.source === 'plan' ? (planned?.name ?? s.city) : nameStop(content, s),
				lat,
				lng,
				nights: s.nights,
				hasPage: content.areas.some((a) => a.country === s.country && a.id === area),
				located,
				verdict: city?.verdict ?? null,
				places: city?.places ?? {
					must: 0,
					maybe: 0,
					total: content.places.filter((p) => p.country === s.country && s.cities.includes(p.city))
						.length,
				},
				start: s.start,
				end: s.end,
				i,
				n: ++n,
				key: s.id,
				cities: s.cities,
				source: s.source,
				state: s.state,
				arrive: s.rides.at(-1)?.kind ?? null,
			};
		});
		// The cities not on the route go with the country's open nights, else with the last time there.
		const same = j.runs.filter((r) => r.country === run.country);
		const holder = same.find((r) => r.open > 0) ?? same.at(-1);
		const on = same.flatMap((r) => r.stops);
		const others = c.cities
			.filter((x) => {
				if (holder !== run) return false;
				const cities =
					content.areas.find((a) => a.country === c.id && a.id === x.area)?.cities ?? [];
				return !on.some(
					(s) => s.city === x.area || s.cities.some((y) => y === x.area || cities.includes(y)),
				);
			})
			.map((x): OtherCity => ({ ...x, key: `${c.id}/${x.area}` }));
		return {
			id: run.id,
			n: at + 1,
			c,
			from: run.from,
			to: run.to,
			nights: diffDays(run.from, run.to),
			open: run.open,
			stops,
			others,
		};
	});
}

/** The flights from and to home, on the days the itinerary starts and ends abroad. */
export function tripLongHaul(lh: LongHaul | null, j: TripJourney): LongHaul | null {
	const first = j.runs[0];
	const last = j.runs.at(-1);
	if (lh === null || first === undefined || last === undefined) return null;
	return {
		in: { ...lh.in, country: first.country, date: first.from },
		out: { ...lh.out, country: last.country, date: last.to },
	};
}

/** How much of a ride is done at `ms`, 0 to 1. */
export function rideShare(ride: { dep: number | null; arr: number | null }, ms: number): number {
	const { dep, arr } = ride;
	if (dep === null || arr === null || arr <= dep) return 0.5;
	return Math.max(0, Math.min(1, (ms - dep) / (arr - dep)));
}
