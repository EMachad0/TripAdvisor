// Everything the Today view shows for one day.
import { lookup, orStr } from '../util.ts';
import { SHIFT } from './constants.ts';
import { dayKey, diffDays, localKey, localStamp, timeOf } from './dates.ts';
import { onDay, upcomingEvents, type OnDay, type Upcoming } from './events.ts';
import { endOrStart, legsSorted, stayCities, stayOn, tripSpan } from './legs.ts';
import {
	checkOutTime,
	nextFlight,
	nextMove,
	positionIn,
	stampAt,
	stopIndexAt,
	tripRoute,
	type Hop,
	type Route,
} from './position.ts';
import { byUrgency, stepsOf, taskDates, topLevelTasks } from './tasks.ts';
import { instantOf, legOffsets } from './tz.ts';
import type { DayDoc, IdDoc, Leg, Task, TripPlace } from './types.ts';

export interface TodayInput<L extends Leg, P extends TripPlace, T extends Task, D extends DayDoc> {
	readonly legs?: readonly L[];
	readonly places?: readonly P[];
	readonly tasks?: readonly T[];
	readonly days?: readonly D[];
	readonly visited?: readonly IdDoc[];
	/** YYYY-MM-DD; today in local time by default. */
	readonly today?: string;
	/** Local stamp "YYYY-MM-DDTHH:MM"; now by default. */
	readonly now?: string;
	/** Hours from UTC of `now`; null (the default): the device's zone. */
	readonly offset?: number | null;
	/** A picked day shown whole: nothing is done yet and every place of the day counts. `now` is its first minute. */
	readonly wholeDay?: boolean;
}

/** One thing to do on a travel day, in order: leave a stay, take a move (or use a ticket), get to the next bed. */
export interface DayStep<L extends Leg> {
	kind: 'leave' | 'move' | 'bed';
	leg: L;
	/** "now": you are on it. */
	state: 'done' | 'now' | 'ahead';
	/** The day it happens; a bed reached after a night on the way is tomorrow's. */
	day: string;
}

export interface TodayModel<L extends Leg, P extends TripPlace, T extends Task, D extends DayDoc> {
	today: string;
	phase: 'none' | 'before' | 'during' | 'after';
	span: { first: string; last: string; days: number } | null;
	dayNumber: number | null;
	toDeparture: number | null;
	/** The stay you are in at `now` (of a whole day, the first one of the day). */
	stay: L | null;
	/** Every stay the lists cover: the one you are in, or all of a whole day's. */
	stays: L[];
	/** Between stays, the place the last move arrived at; '' when unknown. */
	place: string;
	/** The flight or train you are on. */
	underway: L | null;
	/** The day's checkout, moves and next bed in order; empty on a day with no checkout and no new bed. */
	steps: DayStep<L>[];
	tonight: L | null;
	/** The stay after the one you are in. */
	nextStay: L | null;
	country: string | null;
	cities: readonly string[];
	/** The next flight, train or bus that has not left, and the next flight (the same leg when that comes first). */
	move: L | null;
	flight: L | null;
	moves: L[];
	day: D | null;
	shift: string | null;
	onlyToday: OnDay<P>[];
	endingSoon: OnDay<P>[];
	upcoming: Upcoming<P, L>[];
	musts: P[];
	tasks: T[];
	tasksTotal: number;
}

const taskStatus = (t: Task): string => orStr(t.status, t.done === true ? 'done' : 'todo');

/**
 * What a travel day asks for, in the order it happens. `ms` null: the whole day, nothing done. Empty when the day has
 * no checkout and no arrival at a new bed.
 */
function dayStepsOf<L extends Leg>(
	sorted: readonly L[],
	{ stops, hops }: Route<L>,
	day: string,
	offset: number,
	ms: number | null,
	moves: readonly L[],
): DayStep<L>[] {
	const start = instantOf(`${day}T00:00`, offset);
	const first = stopIndexAt(stops, start);
	const localDay = (at: number, off: number): string => dayKey(stampAt(at, off));
	// the places reached on this day, by the clock of each place
	const reached = stops.flatMap((s, i) =>
		i > first && localDay(s.from, s.offset) === day && s.from > start ? [i] : [],
	);
	const onRoad = (h: Hop<L>): boolean =>
		h.exact && h.dep !== null && h.arr !== null && h.dep <= start && start < h.arr;
	const leaving = hops.filter((h) => dayKey(h.leg.start) === day || onRoad(h));
	const lastHop = leaving.at(-1);
	const end = Math.max(first, reached.at(-1) ?? first, lastHop?.to ?? first);
	const now = ms ?? start - 1;
	const at = stopIndexAt(stops, now);
	const depOf = (i: number): number | null =>
		leaving.find((h) => h.to > i && h.dep !== null)?.dep ?? null;

	interface Timed extends DayStep<L> {
		key: number;
	}
	const out: Timed[] = [];

	for (const i of [first, ...reached]) {
		const stay = stops[i]?.stay;
		if (!stay || (i === first && hops.some(onRoad))) continue;
		const ends = dayKey(endOrStart(stay));
		if (i === end ? ends > day || dayKey(stay.start) === day : false) continue;
		const checkOut = ends === day ? checkOutTime(stay) : '';
		const by = checkOut === '' ? null : instantOf(`${day}T${checkOut}`, stops[i]?.offset ?? offset);
		const dep = depOf(i);
		const left = Math.min(by ?? Infinity, dep ?? Infinity, stops[i + 1]?.from ?? Infinity);
		out.push({ kind: 'leave', leg: stay, day, key: left - 1, state: left <= now ? 'done' : 'ahead' });
	}

	const bed = end > first ? stops[end] : undefined;
	const lastKey = (bed?.from ?? Infinity) + 1;
	for (const l of moves) {
		const hop = hops.find((h) => h.leg === l);
		const off = legOffsets(l, sorted);
		const dep = hop?.dep ?? (timeOf(l.start) === '' ? null : instantOf(l.start, off.start ?? offset));
		const arr = hop?.arr ?? (timeOf(l.end) === '' ? null : instantOf(l.end, off.end ?? offset));
		const timedEnd = timeOf(l.end) !== '';
		const over = hop ? at >= hop.to && (hop.arr ?? 0) <= now : timedEnd && (arr ?? Infinity) <= now;
		const on = ms !== null && dep !== null && timedEnd && dep <= now && !over;
		out.push({
			kind: 'move',
			leg: l,
			day,
			// an untimed move follows the checkout; an untimed ticket or note goes last, before the bed
			key: dep ?? (hop ? Math.min(hop.arr ?? lastKey - 2, lastKey - 2) : lastKey - 1),
			state: over ? 'done' : on ? 'now' : 'ahead',
		});
	}
	out.sort((a, b) => a.key - b.key);
	if (bed?.stay)
		out.push({
			kind: 'bed',
			leg: bed.stay,
			day: localDay(bed.from, bed.offset),
			key: lastKey,
			state: at >= end ? 'done' : 'ahead',
		});
	if (!out.some((s) => s.kind !== 'move')) return [];
	// what comes before something already started is over, even when its own end is not on file
	const reachedStep = out.findLastIndex((s) => s.kind === 'move' && s.state !== 'ahead');
	return out.map(({ kind, leg, day: on, state }, i) => ({
		kind,
		leg,
		day: on,
		state: i < reachedStep && timeOf(leg.start) !== '' ? 'done' : state,
	}));
}

/** Everything the Today view shows for one day. */
export function todayModel<L extends Leg, P extends TripPlace, T extends Task, D extends DayDoc>({
	legs = [],
	places = [],
	tasks = [],
	days = [],
	visited = [],
	today = localKey(),
	now = localStamp(),
	offset = null,
	wholeDay = false,
}: TodayInput<L, P, T, D> = {}): TodayModel<L, P, T, D> {
	const sorted = legsSorted(legs);
	const span = tripSpan(sorted);
	const phase = !span
		? 'none'
		: today < span.first
			? 'before'
			: today > span.last
				? 'after'
				: 'during';
	const during = phase === 'during';
	// with no offset, `now` is the device's own wall clock
	const ms = offset === null ? Date.parse(now) : instantOf(now, offset);
	const route = tripRoute(sorted);
	const here = positionIn(route, ms);
	const moves = sorted.filter(
		(l) =>
			l.type !== 'stay' &&
			(dayKey(l.start) === today ||
				((l.type === 'flight' || l.type === 'transport') && dayKey(l.end) === today)),
	);
	const steps = during
		? dayStepsOf(sorted, route, today, offset ?? here.offset, wholeDay ? null : ms, moves)
		: [];
	const daily = steps.flatMap((s) => (s.kind === 'move' ? [] : [s.leg]));
	// A whole day covers each place you are in; one asleep on a train starts where it arrives.
	const stays = !during
		? []
		: wholeDay && daily.length > 0
			? steps.flatMap((s) => (s.kind === 'move' || s.day !== today ? [] : [s.leg]))
			: here.stay
				? [here.stay]
				: [];
	const stay = stays[0] ?? null;
	const tonight = during ? stayOn(sorted, today) : null;
	const country = orStr(stay?.country, during ? here.country : null),
		cities = [...new Set(stays.flatMap((s) => stayCities(s)))];
	const at = wholeDay
		? route.stops.findIndex((s) => s.stay !== null && s.stay === stay)
		: stopIndexAt(route.stops, ms);
	const nextStay =
		route.stops.slice(at + 1).find((s) => s.stay !== null && s.stay !== stay)?.stay ?? null;
	const been = new Set(visited.map((v) => v.id));
	// only what can be reached from where you sleep; a stay with no city on file keeps the whole country
	const happening = (stays.length > 0 ? stays : [null])
		.flatMap((s) => {
			const c = orStr(s?.country, country);
			const own = stayCities(s);
			return c === null
				? []
				: onDay(places, today, { country: c, cities: own }).filter(
						(h) => own.length === 0 || h.reach !== 'far',
					);
		})
		.filter((h, i, all) => all.findIndex((x) => x.place.id === h.place.id) === i);
	const onlyToday = happening.filter((h) => h.kind !== 'on');
	const endingSoon = happening.filter((h) => h.kind === 'on' && h.left <= 7 && !h.season);
	const listed = new Set([...onlyToday, ...endingSoon].map((h) => h.place.id));
	const musts = places
		.filter(
			(p) =>
				p.verdict === 'must' &&
				p.city !== undefined &&
				cities.includes(p.city) &&
				!been.has(p.id) &&
				!listed.has(p.id),
		)
		.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
	// steps show under their task on the To do page; here a task stands for them
	const top = topLevelTasks(tasks);
	const open = top
		.filter((t) => taskStatus(t) !== 'done')
		.sort(byUrgency(today, (t) => taskDates(t, stepsOf(tasks, t.id))));
	return {
		today,
		phase,
		span,
		dayNumber: phase === 'during' && span ? diffDays(span.first, today) + 1 : null,
		toDeparture: phase === 'before' && span ? diffDays(today, span.first) : null,
		stay,
		stays,
		place: during && !stay ? here.place : '',
		underway: during && !wholeDay ? here.underway : null,
		steps,
		tonight,
		nextStay,
		country,
		cities,
		move: nextMove(sorted, ms),
		flight: nextFlight(sorted, ms),
		moves,
		day: days.find((d) => d.id === today) ?? null,
		shift: country !== null ? (lookup(SHIFT, orStr(tonight?.country, country)) ?? null) : null,
		onlyToday,
		endingSoon,
		upcoming: upcomingEvents(
			places.filter((p) => !listed.has(p.id)),
			sorted,
			today,
			{ limit: 6 },
		),
		musts,
		tasks: open,
		tasksTotal: top.length,
	};
}
