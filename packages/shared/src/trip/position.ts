// Where the traveler is at an instant. A stay is the place you are in from the moment the move that brings you there
// arrives until the next move arrives; the date alone never moves you. Everything here compares instants (ms), never
// wall-clock strings, because one day can have two time zones.
//
// How a change of stay is timed, best evidence first:
// 1. the arrival of the last flight or train between the two stays (earlier arrivals of the day are places in
//    between: you are there, with no stay);
// 2. with no timed move, the checkout time of the stay you leave, else midday (the usual checkout time);
// 3. with no stay to leave (a gap before it), the start of the stay's first day.
import { lookup, orStr } from '../util.ts';
import { TZ_OFFSET } from './constants.ts';
import { addDays, dayKey, localKey, localStamp, pad, timeOf } from './dates.ts';
import { endOrStart, legsSorted, namesCity, stayCities, tripSpan } from './legs.ts';
import { instantOf, legOffsets, offsetOn } from './tz.ts';
import type { Leg } from './types.ts';

const HOME = lookup(TZ_OFFSET, 'brazil') ?? 0;
/** Moves inside a city: they do not take you to another one. */
const LOCAL_MODE = /uber|taxi|didi|\b99\b|walk|metro|subway/i;

export interface Position<L extends Leg> {
	/** The stay you are in; null between stays. */
	stay: L | null;
	/** Between stays, the place the last move arrived at ("Furongzhen"); '' when unknown. */
	place: string;
	country: string | null;
	/** Hours from UTC there. */
	offset: number;
	/** The timed flight or train you are on right now. */
	underway: L | null;
}

export interface Stop<L extends Leg> {
	/** The instant you get there. */
	from: number;
	stay: L | null;
	place: string;
	country: string | null;
	offset: number;
}

/** A flight or train that changes where you are. */
export interface Hop<L extends Leg> {
	leg: L;
	/** Instants; null without a time. */
	dep: number | null;
	arr: number | null;
	/** Both ends are timed, so "on it right now" is known. */
	exact: boolean;
	/** Index in `stops` of the place it takes you to. */
	to: number;
}

export interface Route<L extends Leg> {
	stops: Stop<L>[];
	hops: Hop<L>[];
}

const wall = (day: string, time: string, offset: number): number =>
	instantOf(`${day}T${time}`, offset);

/** "YYYY-MM-DDTHH:MM", the wall clock at `offset` hours from UTC at instant `ms`. */
export function stampAt(ms: number, offset: number): string {
	const d = new Date(ms + offset * 36e5);
	return `${String(d.getUTCFullYear())}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** The checkout time of a stay ("12:00"), '' when it has none on file. */
export function checkOutTime(stay: Leg): string {
	const m = /^(\d{1,2}):(\d{2})/.exec(stay.checkOut ?? '');
	return m ? `${pad(m[1] ?? '')}:${m[2] ?? ''}` : '';
}

export interface Slot<L extends Leg> {
	stay: L;
	/** Its first day in the order of the trip, and the day you leave it. */
	day: string;
	last: string;
	/** A stay that starts and ends on one day (a layover). */
	brief: boolean;
}

/** The stays in the order you are in them: one night one stay (the latest to start), a layover on its own day.
 * `sorted` is legsSorted; tripRoute has one stop with a stay per slot, in the same order.
 */
export function slotsOf<L extends Leg>(sorted: readonly L[]): Slot<L>[] {
	const stays = sorted.filter((l) => l.type === 'stay' && dayKey(l.start) !== '');
	const span = tripSpan(stays);
	const slots: Slot<L>[] = [];
	if (!span) return slots;
	const starts = (l: L): string => dayKey(l.start);
	const ends = (l: L): string => dayKey(endOrStart(l));
	let open = null as Slot<L> | null;
	for (let i = 0; i < span.days; i++) {
		const d = addDays(span.first, i);
		for (const l of stays.filter((x) => starts(x) === d && ends(x) === d)) {
			if (open) open.last = d;
			open = null;
			slots.push({ stay: l, day: d, last: d, brief: true });
		}
		const night = stays.filter((x) => starts(x) <= d && d < ends(x)).pop() ?? null;
		if (open?.stay === night) continue;
		if (open) open.last = d;
		open = night ? { stay: night, day: d, last: ends(night), brief: false } : null;
		if (open) slots.push(open);
	}
	return slots;
}

interface Move<L extends Leg> {
	leg: L;
	dep: number | null;
	arr: number | null;
	exact: boolean;
	startDay: string;
	endDay: string;
	endOffset: number;
	local: boolean;
}

function movesOf<L extends Leg>(sorted: readonly L[]): Move<L>[] {
	return sorted
		.filter((l) => (l.type === 'flight' || l.type === 'transport') && dayKey(l.start) !== '')
		.map((leg) => {
			const startDay = dayKey(leg.start),
				endDay = dayKey(endOrStart(leg));
			const off = legOffsets(leg, sorted);
			const fallback = offsetOn(sorted, startDay) ?? HOME;
			const startOffset = off.start ?? fallback,
				endOffset = off.end ?? fallback;
			const dep = timeOf(leg.start) === '' ? null : instantOf(leg.start, startOffset);
			const timedEnd = timeOf(leg.end) !== '';
			const arr = timedEnd
				? instantOf(leg.end, endOffset)
				: endDay > startDay
					? wall(endDay, '12:00', endOffset)
					: dep;
			return {
				leg,
				dep,
				arr,
				exact: dep !== null && timedEnd,
				startDay,
				endDay,
				endOffset,
				local: leg.type === 'transport' && LOCAL_MODE.test(leg.mode ?? ''),
			};
		})
		.sort(
			(a, b) =>
				(a.dep ?? wall(a.startDay, '00:00', a.endOffset)) -
				(b.dep ?? wall(b.startDay, '00:00', b.endOffset)),
		);
}

const goesTo = (l: Leg, cities: readonly string[]): boolean =>
	cities.some((c) => namesCity(l.toName, c) || namesCity(l.to, c));
const leavesFrom = (l: Leg, cities: readonly string[]): boolean =>
	cities.some((c) => namesCity(l.fromName, c) || namesCity(l.from, c));

/** The moves that lead into a layover: the ones up to the flight that lands there, not the one that leaves it. */
function movesInto<L extends Leg>(stay: L, moves: Move<L>[]): Move<L>[] {
	const cities = stayCities(stay);
	const named = moves.findIndex((m) => goesTo(m.leg, cities));
	if (named >= 0) return moves.slice(0, named + 1);
	const { order } = stay;
	if (order !== undefined && moves.every((m) => m.leg.order !== undefined))
		return moves.filter((m) => (m.leg.order ?? 0) < order);
	return moves.slice(0, 1).filter((m) => !leavesFrom(m.leg, cities));
}

/** Every place of the trip with the instant you get there, and the flights and trains between them. */
export function tripRoute<L extends Leg>(legs: readonly L[] = []): Route<L> {
	const sorted = legsSorted(legs);
	const slots = slotsOf(sorted);
	let free = movesOf(sorted);
	const stops: Stop<L>[] = [];
	const hops: Hop<L>[] = [];
	const push = (s: Stop<L>): void => {
		stops.push({ ...s, from: Math.max(s.from, stops.at(-1)?.from ?? s.from) });
	};
	const offsetOf = (stay: L): number => legOffsets(stay, sorted).start ?? HOME;

	for (let i = 0; i <= slots.length; i++) {
		const a = slots[i - 1],
			b = slots[i];
		let into = free.filter(
			(m) => (b === undefined || m.startDay <= b.day) && (a === undefined || m.endDay >= a.last),
		);
		if (b?.brief === true) into = movesInto(b.stay, into);
		free = free.filter((m) => !into.includes(m));
		const far = into.filter((m) => !m.local);
		const used = far.length > 0 || b === undefined ? far : into;
		const timed = used.filter((m) => m.arr !== null);

		// The stay you left lasts until the next arrival, or to the end of its day when no move follows it.
		const first = used[0];
		const follows = first !== undefined && a !== undefined && first.startDay <= addDays(a.last, 1);
		if (a && !follows && (b === undefined || b.day > addDays(a.last, 1))) {
			const offset = offsetOf(a.stay);
			push({
				from: wall(addDays(a.last, 1), '00:00', offset),
				stay: null,
				place: '',
				country: null,
				offset,
			});
		}

		const named = b ? timed.findIndex((m) => goesTo(m.leg, stayCities(b.stay))) : -1;
		const lastHop = named >= 0 ? named : timed.length - 1;
		const country =
			a?.stay.country !== undefined && a.stay.country === b?.stay.country ? a.stay.country : null;
		const untimedAt = (m: Move<L> | undefined): number => {
			if (a && (b === undefined || a.last === b.day) && !(a.brief && m === undefined)) {
				const own = dayKey(endOrStart(a.stay)) === a.last ? checkOutTime(a.stay) : '';
				return wall(a.last, orStr(own, '12:00'), offsetOf(a.stay));
			}
			if (m) return wall(m.endDay, '12:00', m.endOffset);
			if (b === undefined) return NaN;
			const start = a?.brief === true && a.day === b.day ? addDays(b.day, 1) : b.day;
			return wall(start, '00:00', offsetOf(b.stay));
		};
		const ride = (m: Move<L>, to: number): void => {
			hops.push({ leg: m.leg, dep: m.dep, arr: m.arr, exact: m.exact, to });
		};

		const between = b === undefined ? used : timed.slice(0, Math.max(0, lastHop));
		for (const m of between) {
			// Without an arrival time, or back in the city you are leaving, it is not a new place.
			if (b !== undefined && (!m.exact || (a && goesTo(m.leg, stayCities(a.stay))))) {
				ride(m, Math.max(0, stops.length - 1));
				continue;
			}
			push({
				from: m.arr ?? untimedAt(m),
				stay: null,
				place: orStr(m.leg.toName, orStr(m.leg.to, '')),
				country,
				offset: m.endOffset,
			});
			ride(m, stops.length - 1);
		}
		if (!b) break;
		const arrival = timed[lastHop];
		push({
			from: arrival?.arr ?? untimedAt(used.at(-1)),
			stay: b.stay,
			place: '',
			country: orStr(b.stay.country, null),
			offset: offsetOf(b.stay),
		});
		for (const m of used) if (!between.includes(m)) ride(m, stops.length - 1);
	}
	return { stops, hops };
}

/** The index in `stops` of where you are at `ms`; -1 before the first. */
export const stopIndexAt = (stops: readonly Stop<Leg>[], ms: number): number =>
	stops.findLastIndex((s) => s.from <= ms);

/** Where you are at instant `ms`, from a route already worked out. */
export function positionIn<L extends Leg>({ stops, hops }: Route<L>, ms: number): Position<L> {
	const here = stops[stopIndexAt(stops, ms)];
	return {
		stay: here?.stay ?? null,
		place: here?.place ?? '',
		country: here?.country ?? null,
		offset: here?.offset ?? HOME,
		underway:
			hops.find(
				(h) => h.exact && h.dep !== null && h.arr !== null && h.dep <= ms && ms < h.arr,
			)?.leg ?? null,
	};
}

/** Where you are at instant `ms`: it changes when a move arrives, not at midnight. */
export const positionAt = <L extends Leg>(legs: readonly L[], ms: number): Position<L> =>
	positionIn(tripRoute(legs), ms);

/** The first instant of a day where you wake up on it, with that place's offset. */
export function dayStart(legs: readonly Leg[], day: string): { ms: number; offset: number } {
	const route = tripRoute(legs);
	const guess = positionIn(route, wall(day, '00:00', 0)).offset;
	const { offset } = positionIn(route, wall(day, '00:00', guess));
	return { ms: wall(day, '00:00', offset), offset };
}

export interface TripClock {
	/** YYYY-MM-DD */
	today: string;
	/** "YYYY-MM-DDTHH:MM", local to where you are. */
	now: string;
	/** The UTC offset `today` and `now` are in; null: the device's own zone. */
	offset: number | null;
	/** A picked day, shown whole, instead of an instant of it. */
	wholeDay?: boolean;
}

/**
 * Which day and time it is for the traveler. During the trip that is the clock of where they are (positionAt),
 * whatever zone the phone is set to. Before and after the trip, and with no dated legs, it is the device's own.
 * `device` is the device's local date and stamp at `ms` (passed in so tests do not depend on the machine's zone).
 */
export function tripClock(
	legs: readonly Leg[],
	ms: number,
	device: { day: string; stamp: string } = {
		day: localKey(new Date(ms)),
		stamp: localStamp(new Date(ms)),
	},
): TripClock {
	const span = tripSpan(legs);
	if (span !== null) {
		const { offset } = positionAt(legs, ms);
		const now = stampAt(ms, offset);
		const today = dayKey(now);
		if (span.first <= today && today <= span.last) return { today, now, offset };
	}
	return { today: device.day, now: device.stamp, offset: null };
}

/** A flight, train or bus: it takes you somewhere else. A taxi, a walk or the metro does not. */
export const isMove = (l: Leg): boolean =>
	l.type === 'flight' || (l.type === 'transport' && !LOCAL_MODE.test(l.mode ?? ''));

/** The first of the moves `counts` accepts to leave after `ms`. One with no time counts until its day is over there. */
function nextToLeave<L extends Leg>(
	legs: readonly L[],
	ms: number,
	counts: (l: L) => boolean,
): L | null {
	const sorted = legsSorted(legs);
	let best: { leg: L; at: number } | null = null;
	for (const leg of sorted) {
		const day = dayKey(leg.start);
		if (day === '' || !counts(leg)) continue;
		const offset = legOffsets(leg, sorted).start ?? positionAt(sorted, ms).offset;
		const timed = timeOf(leg.start) !== '';
		const at = timed ? instantOf(leg.start, offset) : wall(day, '00:00', offset);
		const gone = timed ? at <= ms : wall(addDays(day, 1), '00:00', offset) <= ms;
		if (!gone && (best === null || at < best.at)) best = { leg, at };
	}
	return best?.leg ?? null;
}

/** The next flight that has not left at instant `ms`. */
export const nextFlight = <L extends Leg>(
	legs: readonly L[] = [],
	ms: number = Date.now(),
): L | null => nextToLeave(legs, ms, (l) => l.type === 'flight');

/** The next flight, train or bus that has not left at instant `ms`. */
export const nextMove = <L extends Leg>(
	legs: readonly L[] = [],
	ms: number = Date.now(),
): L | null => nextToLeave(legs, ms, isMove);
