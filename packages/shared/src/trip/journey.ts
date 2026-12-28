// The trip as one line of stops, from the first bed abroad to the last. The itinerary's stays decide the cities, their
// order and their dates; the saved route plan only fills nights that have no stay yet and are still ahead.
//
// - Stays that follow each other in one city are one stop. Coming back to a city after another is a new stop.
// - A stay of no nights (a layover) is a stop with 0 nights.
// - Stays at home, before or after the trip, are not stops.
// - A plan city goes into the first open nights after the city it follows in the plan, and before the next plan city
//   that has a stay. With no such nights it is not a stop: the itinerary has passed it by.
import { addDays, dayKey, diffDays } from './dates.ts';
import { citySlug, endOrStart, legsSorted, stayCities, stayName } from './legs.ts';
import { positionIn, slotsOf, stampAt, tripRoute, type Hop } from './position.ts';
import type { Leg } from './types.ts';

/** The traveler's own country. */
export const HOME_COUNTRY = 'brazil';

export interface JourneyPlanStop {
	readonly area: string;
	/** City ids the area covers. */
	readonly cities: readonly string[];
	readonly nights: number | null;
}

/** One country of the saved route plan, with its days. */
export interface JourneyPlan {
	readonly country: string;
	/** YYYY-MM-DD */
	readonly from: string;
	readonly to: string;
	readonly stops: readonly JourneyPlanStop[];
}

export type RideKind = 'plane' | 'train' | 'bus' | 'ferry' | 'car' | 'other';

export interface Ride<L extends Leg> {
	leg: L;
	kind: RideKind;
	/** Instants; null without a time. */
	dep: number | null;
	arr: number | null;
	/** On it from one day into the next. */
	overnight: boolean;
}

export type StopState = 'past' | 'here' | 'ahead';

export interface JourneyStop<L extends Leg> {
	/** `<country>/<city>`, with `~2` for the second time there. */
	id: string;
	source: 'stay' | 'plan';
	country: string;
	/** The city id (a plan stop: its area id). */
	city: string;
	cities: readonly string[];
	stays: readonly L[];
	/** YYYY-MM-DD; null while the plan has no nights for the stops before it. */
	start: string | null;
	end: string | null;
	/** 0 for a layover; null when the plan leaves them open. */
	nights: number | null;
	state: StopState;
	/** The flights and trains that bring the traveler here, in order. */
	rides: readonly Ride<L>[];
}

/** Stops of one country that follow each other. A country visited twice has two runs. */
export interface CountryRun<L extends Leg> {
	/** The country id, with `~2` for the second time. */
	id: string;
	country: string;
	stops: JourneyStop<L>[];
	from: string;
	to: string;
	/** Nights ahead with no stay in the itinerary. */
	open: number;
}

export interface Journey<L extends Leg> {
	phase: 'none' | 'before' | 'during' | 'after';
	/** YYYY-MM-DD where the traveler is. */
	today: string;
	/** Hours from UTC where the traveler is. */
	offset: number;
	stops: JourneyStop<L>[];
	runs: CountryRun<L>[];
	/** The stop the traveler is at. */
	here: JourneyStop<L> | null;
	/** The first stop still ahead. */
	next: JourneyStop<L> | null;
	/** The flight or train the traveler is on, between two stops (null: home). */
	moving: { ride: Ride<L>; from: JourneyStop<L> | null; to: JourneyStop<L> | null } | null;
	/** Between two stops and not moving: the place the last move arrived at; '' when unknown. */
	place: string;
}

/** What a flight or transfer leg goes by. */
export function rideKind(l: Leg): RideKind {
	const mode = l.mode ?? '';
	if (l.type === 'flight' || /flight|plane/i.test(mode)) return 'plane';
	if (/train|rail|shinkansen|maglev/i.test(mode)) return 'train';
	if (/bus|coach/i.test(mode)) return 'bus';
	if (/ferry|boat/i.test(mode)) return 'ferry';
	if (/uber|taxi|didi|\b99\b|walk|metro|subway|car/i.test(mode)) return 'car';
	return 'other';
}

const rideOf = <L extends Leg>(h: Hop<L>): Ride<L> => ({
	leg: h.leg,
	kind: rideKind(h.leg),
	dep: h.dep,
	arr: h.arr,
	overnight: dayKey(endOrStart(h.leg)) > dayKey(h.leg.start),
});

/** The city id of a stay; without one, its name written as an id. */
const cityOf = (stay: Leg): string => stayCities(stay)[0] ?? citySlug(stayName(stay));

interface Visit<L extends Leg> {
	country: string;
	city: string;
	cities: string[];
	stays: L[];
	start: string;
	end: string;
	/** Its first and last index in the route's stops, and the instants it runs between. */
	first: number;
	last: number;
	from: number;
	until: number;
	rides: Ride<L>[];
}

function visitsOf<L extends Leg>(legs: readonly L[]): Visit<L>[] {
	const { stops, hops } = tripRoute(legs);
	const slots = slotsOf(legsSorted(legs));
	const out: Visit<L>[] = [];
	let k = 0;
	for (const [i, stop] of stops.entries()) {
		if (stop.stay === null) continue;
		const slot = slots[k++];
		if (slot === undefined) continue;
		const { stay } = stop;
		const country = stay.country ?? '';
		const city = cityOf(stay);
		const until = stops[i + 1]?.from ?? Infinity;
		const prev = out.at(-1);
		const into = hops.filter((h) => h.to > (prev?.last ?? -1) && h.to <= i);
		const same = prev?.country === country && prev.city === city;
		// Days with no stay between two stays of one city still count as that city, unless a trip was made in them.
		if (same && (slot.day <= prev.end || into.length === 0)) {
			if (!prev.stays.includes(stay)) prev.stays.push(stay);
			for (const c of stayCities(stay)) if (!prev.cities.includes(c)) prev.cities.push(c);
			prev.end = slot.last;
			prev.last = i;
			prev.until = until;
			continue;
		}
		const rides = into.map(rideOf);
		const far = rides.filter((r) => r.kind !== 'car');
		out.push({
			country,
			city,
			cities: stayCities(stay).length > 0 ? [...stayCities(stay)] : [city],
			stays: [stay],
			start: slot.day,
			end: slot.last,
			first: i,
			last: i,
			from: stop.from,
			until,
			rides: far.length > 0 ? far : rides,
		});
	}
	return out;
}

interface Gap {
	from: string;
	to: string;
}

/** The nights of a country's days with no stay anywhere and no overnight move, as runs. */
function gapsOf(plan: JourneyPlan, taken: ReadonlySet<string>): Gap[] {
	const out: Gap[] = [];
	for (let d = plan.from; d < plan.to; d = addDays(d, 1)) {
		if (taken.has(d)) continue;
		const last = out.at(-1);
		if (last?.to === d) last.to = addDays(d, 1);
		else out.push({ from: d, to: addDays(d, 1) });
	}
	return out;
}

const overlaps = (a: readonly string[], b: readonly string[]): boolean =>
	a.some((x) => b.includes(x));

interface Placed {
	stop: JourneyPlanStop;
	gap: Gap;
	start: string | null;
	end: string | null;
	nights: number | null;
}

/** Where the plan's cities with no stay go (see the head of this file). */
function placePlan<L extends Leg>(
	plan: JourneyPlan,
	gaps: readonly Gap[],
	visits: readonly Visit<L>[],
): Placed[] {
	const out: Placed[] = [];
	const visitsTo = (s: JourneyPlanStop): Visit<L>[] =>
		visits.filter((v) => overlaps(v.cities, s.cities) || v.city === s.area);
	const known = visits.length > 0;
	let at = 0;
	/** The next free day of the current gap; null once a stop before has no nights. */
	let cursor: string | null = gaps[0]?.from ?? null;
	const goTo = (i: number): void => {
		at = i;
		cursor = gaps[i]?.from ?? null;
	};
	for (const [i, stop] of plan.stops.entries()) {
		if (visitsTo(stop).length > 0) continue;
		const after = plan.stops.slice(0, i).findLast((s) => visitsTo(s).length > 0);
		const before = plan.stops.slice(i + 1).find((s) => visitsTo(s).length > 0);
		const min = (after && visitsTo(after).at(-1)?.end) ?? '';
		const max = (before && visitsTo(before)[0]?.start) ?? '';
		const wanted = gaps.findIndex((g, j) => j >= at && g.from >= min);
		if (wanted < 0) continue;
		if (wanted > at) goTo(wanted);
		if (known && cursor !== null && cursor >= (gaps[at]?.to ?? '')) goTo(at + 1);
		const gap = gaps[at];
		if (gap === undefined) break;
		if (max !== '' && max >= min && gap.from >= max) continue;
		const nights = stop.nights !== null && stop.nights > 0 ? stop.nights : null;
		const start: string | null = cursor;
		let end = start !== null && nights !== null ? addDays(start, nights) : null;
		if (known && end !== null && end > gap.to) end = gap.to;
		out.push({
			stop,
			gap,
			start,
			end,
			nights: start !== null && end !== null ? diffDays(start, end) : nights,
		});
		cursor = end;
	}
	return out;
}

const counted = (seen: Map<string, number>, key: string): string => {
	const n = (seen.get(key) ?? 0) + 1;
	seen.set(key, n);
	return n === 1 ? key : `${key}~${String(n)}`;
};

/** The trip at instant `ms`: every stop in order, where the traveler is, and what comes next. */
export function journey<L extends Leg>(
	legs: readonly L[],
	plans: readonly JourneyPlan[],
	ms: number,
): Journey<L> {
	const route = tripRoute(legs);
	const position = positionIn(route, ms);
	const today = dayKey(stampAt(ms, position.offset));
	const all = visitsOf(legs);
	const visits = all.filter((v) => v.country !== HOME_COUNTRY);

	// ---- the move under way, when it leads to another stop (a day trip leaves you where you sleep)
	const hop = route.hops.find((h) => h.leg === position.underway);
	const arriving = hop ? all.find((v) => v.first <= hop.to && hop.to <= v.last) : undefined;
	const travels =
		hop !== undefined && !(arriving && hop.dep !== null && hop.dep >= arriving.from);
	const target = travels ? all.find((v) => v.last >= hop.to) : undefined;
	const origin = travels ? all.findLast((v) => v.last < hop.to) : undefined;

	const stateOf = (v: Visit<L>): StopState =>
		v.until <= ms || v === origin ? 'past' : v.from <= ms ? 'here' : 'ahead';

	// ---- the open nights and the plan's cities in them
	const taken = new Set<string>();
	const take = (from: string, to: string): void => {
		for (let d = from; d < to; d = addDays(d, 1)) taken.add(d);
	};
	for (const v of all) take(v.start, v.end === v.start ? addDays(v.start, 1) : v.end);
	for (const h of route.hops) take(dayKey(h.leg.start), dayKey(endOrStart(h.leg)));

	interface Item {
		day: string;
		country: string;
		/** Open nights that start here (a marker, no stop). */
		gap: Gap | null;
		visit: Visit<L> | null;
		placed: Placed | null;
	}
	const items: Item[] = visits.map((visit) => ({
		day: visit.start,
		country: visit.country,
		gap: null,
		visit,
		placed: null,
	}));
	for (const plan of plans) {
		const gaps = gapsOf(plan, taken).filter((g) => visits.length === 0 || g.to > today);
		const placed = placePlan(
			plan,
			gaps,
			visits.filter((v) => v.country === plan.country),
		);
		for (const gap of gaps) {
			const base = { day: gap.from, country: plan.country, visit: null };
			items.push({ ...base, gap, placed: null });
			for (const p of placed) if (p.gap === gap) items.push({ ...base, gap: null, placed: p });
		}
	}
	items.sort((a, b) => a.day.localeCompare(b.day));

	// ---- the line of stops, and its countries
	const ids = new Map<string, number>();
	const runIds = new Map<string, number>();
	const stops: JourneyStop<L>[] = [];
	const runs: CountryRun<L>[] = [];
	const byVisit = new Map<Visit<L>, JourneyStop<L>>();
	for (const { country, gap, visit, placed } of items) {
		let run = runs.at(-1);
		if (run?.country !== country) {
			run = { id: counted(runIds, country), country, stops: [], from: '', to: '', open: 0 };
			runs.push(run);
		}
		const reach = (from: string | null, to: string | null): void => {
			if (from !== null && (run.from === '' || from < run.from)) run.from = from;
			if (to !== null && to > run.to) run.to = to;
		};
		if (gap) {
			run.open += diffDays(gap.from, gap.to);
			reach(gap.from, gap.to);
			continue;
		}
		const city = visit?.city ?? placed?.stop.area ?? '';
		const stop: JourneyStop<L> = {
			id: counted(ids, `${country}/${city}`),
			source: visit ? 'stay' : 'plan',
			country,
			city,
			cities: visit?.cities ?? placed?.stop.cities ?? [],
			stays: visit?.stays ?? [],
			start: visit?.start ?? placed?.start ?? null,
			end: visit?.end ?? placed?.end ?? null,
			nights: visit ? diffDays(visit.start, visit.end) : (placed?.nights ?? null),
			state: visit ? stateOf(visit) : 'ahead',
			rides: visit?.rides ?? [],
		};
		if (visit) byVisit.set(visit, stop);
		reach(stop.start, stop.end);
		stops.push(stop);
		run.stops.push(stop);
	}

	const stopOf = (v: Visit<L> | undefined): JourneyStop<L> | null =>
		(v && byVisit.get(v)) ?? null;
	const here = stops.find((s) => s.state === 'here') ?? null;
	const next = stops.find((s) => s.state === 'ahead') ?? null;
	const moving =
		travels && (stopOf(origin) !== null || stopOf(target) !== null)
			? { ride: rideOf(hop), from: stopOf(origin), to: stopOf(target) }
			: null;
	const started = moving !== null || stops.some((s) => s.state !== 'ahead');
	return {
		phase:
			stops.length === 0
				? 'none'
				: !started
					? 'before'
					: here === null && next === null && moving === null
						? 'after'
						: 'during',
		today,
		offset: position.offset,
		stops,
		runs,
		here,
		next,
		moving,
		place: here === null && moving === null ? position.place : '',
	};
}

