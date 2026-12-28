// Legs of the itinerary: flights, stays, transfers and notes.
import { orStr } from '../util.ts';
import { dayKey, diffDays } from './dates.ts';
import type { Leg } from './types.ts';

/** The end of a leg, or its start when it has none. */
export const endOrStart = (l: Leg): string | undefined => orStr(l.end, l.start);

/**
 * Itinerary order: by day; on one day the flights, trains and tickets come before a stay that starts that day (you
 * arrive, then check in), then by time and `order`. Undated legs last.
 */
export const legsSorted = <L extends Leg>(legs: readonly L[] = []): L[] => {
	const day = (l: L): string => orStr(dayKey(l.start), '9999');
	const stayLast = (l: L): number => (l.type === 'stay' ? 1 : 0);
	return [...legs].sort(
		(a, b) =>
			day(a).localeCompare(day(b)) ||
			stayLast(a) - stayLast(b) ||
			orStr(a.start, '9999').localeCompare(orStr(b.start, '9999')) ||
			(a.order ?? 0) - (b.order ?? 0),
	);
};

/** First and last day of the trip, or null when nothing is dated. */
export function tripSpan(
	legs: readonly Leg[] = [],
): { first: string; last: string; days: number } | null {
	const dated = legs.filter((l) => dayKey(l.start) !== '');
	if (dated.length === 0) return null;
	const first = dated.map((l) => dayKey(l.start)).sort()[0] ?? '';
	const last = dated.map((l) => dayKey(endOrStart(l))).sort().at(-1) ?? '';
	return { first, last, days: diffDays(first, last) + 1 };
}

const isDatedStay = (l: Leg): boolean => l.type === 'stay' && dayKey(l.start) !== '';

/** The stay you sleep in on the night of `day` (a same-day stay, like a layover, counts on its day). */
export function stayOn<L extends Leg>(legs: readonly L[] = [], day: string): L | null {
	return (
		legsSorted(legs)
			.filter((l) => {
				if (!isDatedStay(l)) return false;
				const a = dayKey(l.start),
					b = dayKey(endOrStart(l));
				return a <= day && (day < b || (a === b && day === a));
			})
			.pop() ?? null
	);
}

/**
 * The stay a calendar day belongs to: the night's stay, or the stay you check out of that day. Where you are at a
 * given moment is positionAt (position.ts): on a travel day this is already the next city.
 */
export function hereOn<L extends Leg>(legs: readonly L[] = [], day: string): L | null {
	return (
		stayOn(legs, day) ??
		legsSorted(legs)
			.filter(
				(l) => isDatedStay(l) && dayKey(l.start) <= day && dayKey(endOrStart(l)) === day,
			)
			.pop() ??
		null
	);
}

/** Everything that touches `day`: stays covering it, flights leaving or landing, transfers and notes starting. */
export function eventsOn<L extends Leg>(legs: readonly L[] = [], day: string): L[] {
	return legsSorted(legs).filter((l) => {
		const a = dayKey(l.start),
			b = dayKey(endOrStart(l));
		if (a === '') return false;
		if (l.type === 'stay') return a <= day && day <= b;
		if (l.type === 'flight') return a === day || b === day;
		return a === day;
	});
}

/** City ids a stay covers ("city" or "cities": a stay can be one block of two towns). */
export function stayCities(stay: Leg | null | undefined): readonly string[] {
	if (!stay) return [];
	if (stay.cities && stay.cities.length > 0) return stay.cities;
	return stay.city !== undefined && stay.city !== '' ? [stay.city] : [];
}

/** Lower case words of a name joined by dashes, as city ids are written: "xian" from "Xi'an". */
export const citySlug = (s: string): string =>
	s
		.normalize('NFD')
		.replace(/[\u0300-\u036f'’]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

/** True when a name ("Chongqing East", "São Paulo (GRU)") contains the city with this id as whole words. */
export const namesCity = (name: string | null | undefined, city: string): boolean =>
	city !== '' && `-${citySlug(name ?? '')}-`.includes(`-${city}-`);

/**
 * Where a stay is, in a word or two: "Shanghai" from "Shanghai · Dayin hostel" and from "Dayin hostel · Shanghai (East
 * Road)". The part of the title that is the stay's city; with none, the first part.
 */
export function stayName(stay: Leg | null | undefined): string {
	const parts = (stay?.title ?? '').split(' · ').map((x) => x.trim());
	const bare = parts.map((x) => x.replace(/\s*\([^)]*\)\s*$/, ''));
	const cities = stayCities(stay);
	return bare.find((x) => cities.includes(citySlug(x))) ?? orStr(parts[0], 'Stay');
}
