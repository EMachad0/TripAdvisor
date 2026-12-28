// The Today screen's view model (port of game/public/trip.js viewToday, countdown, answerRow and the clocks).
// Pure: the day and the instant come in as arguments, so tests pin "today" without touching the clock. The maths
// itself is @atr/shared's todayModel (and which day and place "now" is: positionAt, tripClock); this file adds the text.
import {
	dayKey,
	dayStart,
	diffDays,
	inDays,
	instantOf,
	legOffsets,
	pad,
	stayCities,
	stayName,
	timeOf,
	todayModel,
	TZ_OFFSET,
	tzLabel,
	type OnDay,
	type DayStep,
	type TodayModel,
	type TripClock,
	type Upcoming,
} from '@atr/shared/trip';
import type { Rating } from '@atr/shared/elo';
import type { Answer, ContentCountry, ContentPlace } from '#lib/content/types.js';
import { taskStatus } from '../money/record/schema.ts';
import { flag, num, str } from '../money/trip-docs.ts';
import { countryName, fmtDay, fmtShort, or, plural } from '../trip/format.ts';
import type { TripDay, TripDoc, TripLeg } from '../trip/types.ts';

/** A place as Today reads it: the content card plus the traveler's call, note and game rating. */
export type TodayPlace = ContentPlace & {
	verdict: 'must' | 'maybe' | 'skip' | null;
	note: string | null;
	rating: number | null;
};

/** A task as Today reads it (old taskRow fields). */
export interface TodayTask {
	id: string;
	title: string;
	note: string;
	status: 'todo' | 'doing' | 'done';
	done: boolean;
	order: number;
	suggested: boolean;
	/** The task this one is a step of ('' for a task). */
	parent: string;
	opens: string;
	due: string;
}

export type Model = TodayModel<TripLeg, TodayPlace, TodayTask, TripDay>;

/** Typed tasks from trip.all (a hand-edited field of the wrong type reads as missing). */
export function todayTasks(docs: readonly TripDoc[]): TodayTask[] {
	return docs.map((x) => {
		const status = taskStatus(x);
		return {
			id: x.id,
			title: str(x, 'title'),
			note: str(x, 'note'),
			status,
			done: status === 'done',
			order: num(x, 'order'),
			suggested: flag(x, 'suggested'),
			parent: str(x, 'parent'),
			opens: str(x, 'opens'),
			due: str(x, 'due'),
		};
	});
}

/** The cards joined with feedback.state (old GET /api/state did this join on the server). */
export function todayPlaces(
	places: readonly ContentPlace[],
	verdicts: Readonly<Record<string, 'must' | 'maybe' | 'skip' | undefined>>,
	notes: Readonly<Record<string, string>>,
	ratings: Readonly<Record<string, Rating>>,
): TodayPlace[] {
	return places.map((p) => ({
		...p,
		verdict: verdicts[p.id] ?? null,
		note: notes[p.id] ?? null,
		rating: ratings[p.id]?.rating ?? null,
	}));
}

/** todayModel for one clock (explicit day and stamp, never the machine's). */
export function modelFor(
	input: {
		legs: readonly TripLeg[];
		places: readonly TodayPlace[];
		tasks: readonly TodayTask[];
		days: readonly TripDay[];
		visited: readonly { id: string }[];
	},
	clock: TripClock,
): Model {
	return todayModel({ ...input, ...clock });
}

/** A day picked on the page (/today/<date>), shown whole: from its first minute, where the traveler wakes up. */
export const pinnedClock = (legs: readonly TripLeg[], day: string): TripClock => ({
	today: day,
	now: `${day}T00:00`,
	offset: dayStart(legs, day).offset,
	wholeDay: true,
});

/** A YYYY-MM-DD that is a real date, else null (the /today/<date> argument). */
export function dayArg(raw: string | undefined): string | null {
	if (raw === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
	const d = new Date(`${raw}T00:00:00Z`);
	return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : raw;
}

/** IANA zones of the clocks row (the old TZ table). */
export const CLOCK_ZONES: Readonly<Record<string, string>> = {
	brazil: 'America/Sao_Paulo',
	china: 'Asia/Shanghai',
	'hong-kong': 'Asia/Hong_Kong',
	singapore: 'Asia/Singapore',
	thailand: 'Asia/Bangkok',
	korea: 'Asia/Seoul',
	japan: 'Asia/Tokyo',
};

export interface Clock {
	country: string;
	/** "São Paulo", or the country's name. */
	name: string;
	/** "Sun" */
	weekday: string;
	/** "14:05" */
	time: string;
	/** Hours from UTC (TZ_OFFSET), for the label. */
	offset: number | null;
}

/** The clocks row: São Paulo and China before the trip, else the country you are in and São Paulo. */
export function clocks(
	m: Pick<Model, 'phase' | 'country'>,
	ms: number,
	countries: readonly ContentCountry[],
): Clock[] {
	const ids =
		m.phase === 'before'
			? ['brazil', 'china']
			: [...new Set([m.country, 'brazil'].filter((c): c is string => c !== null && c !== ''))];
	return ids.map((c) => {
		const { weekday, time } = clockAt(ms, CLOCK_ZONES[c]);
		return {
			country: c,
			name: c === 'brazil' ? 'São Paulo' : countryName(c, countries),
			weekday,
			time,
			offset: TZ_OFFSET[c] ?? null,
		};
	});
}

/** Weekday and HH:MM at `ms` in an IANA zone ("–" when the zone is unknown, as the old clock()). */
export function clockAt(ms: number, zone: string | undefined): { weekday: string; time: string } {
	if (zone === undefined) return { weekday: '', time: '–' };
	try {
		const parts = new Intl.DateTimeFormat('en-GB', {
			timeZone: zone,
			hour: '2-digit',
			minute: '2-digit',
			weekday: 'short',
			hourCycle: 'h23',
		}).formatToParts(ms);
		const get = (t: Intl.DateTimeFormatPartTypes): string =>
			parts.find((p) => p.type === t)?.value ?? '';
		return { weekday: get('weekday'), time: `${get('hour')}:${get('minute')}` };
	} catch {
		return { weekday: '', time: '–' };
	}
}

export interface Head {
	/** "Sun 15 Nov 2026", plus " · not today" for a picked day. */
	eyebrow: string;
	/** The h1: plain text, then the stay name in italics during the trip. */
	title: string;
	titleStay: string;
	lede: string;
}

/** Two stays in the same city: changing between them is a change of bed, not of city. */
export const sameCity = (a: TripLeg, b: TripLeg): boolean =>
	stayCities(a).some((c) => stayCities(b).includes(c));

/** "On the way to Chongqing East, arriving 20:25 UTC+8." */
function onTheWay(m: Model, move: TripLeg, legs: readonly TripLeg[]): string {
	const to = or(move.toName, or(move.to, m.nextStay ? stayName(m.nextStay) : 'the next stop'));
	const day = dayKey(move.end) === m.today ? '' : `${fmtDay(move.end)} `;
	const zone = tzLabel(legOffsets(move, legs).end);
	return `On the way to ${to}, arriving ${day}${timeOf(move.end)}${zone === '' ? '' : ` ${zone}`}.`;
}

/** What is said of the stay you are in: nights left, a layover, or that you leave it. */
function stayLine(m: Model, stay: TripLeg): string {
	const next = m.nextStay;
	const leaving =
		m.steps.some((s) => s.kind === 'leave' && s.leg === stay) ||
		dayKey(or(stay.end, stay.start ?? '')) < m.today;
	if (leaving && next && dayKey(next.start) <= m.today && sameCity(stay, next))
		return 'You change beds today, in the same city.';
	const then = next
		? ` Next: ${sameCity(stay, next) ? 'another bed in ' : ''}${stayName(next)}.`
		: '';
	if (leaving) return `You leave today.${then}`;
	const left = diffDays(m.today, dayKey(or(stay.end, stay.start ?? '')));
	if (left > 0) return `${plural(left, 'more night')} here, until ${fmtDay(stay.end)}.${then}`;
	return `${dayKey(stay.start) === m.today ? 'Just for today.' : 'You leave today.'}${then}`;
}

/** The header of the page. `legs` gives the arrival its zone while you are on a train. */
export function head(
	m: Model,
	isReal: boolean,
	countries: readonly ContentCountry[],
	legs: readonly TripLeg[] = [],
): Head {
	const k = m.today;
	const eyebrow = `${fmtDay(k)} ${k.slice(0, 4)}${isReal ? '' : ' · not today'}`;
	let title = 'No trip dates yet',
		titleStay = '',
		lede = '';
	if (m.phase === 'before' && m.span) {
		title =
			m.toDeparture === 0 ? 'You leave today' : `${plural(m.toDeparture ?? 0, 'day')} to departure`;
		lede = `The trip runs ${fmtDay(m.span.first)} → ${fmtDay(m.span.last)}, ${String(m.span.days)} days.`;
	} else if (m.phase === 'during' && m.span) {
		title = `Day ${String(m.dayNumber ?? 0)} of ${String(m.span.days)}`;
		const names = m.stays.map((s) => stayName(s));
		if (m.underway && m.nextStay) names.push(stayName(m.nextStay));
		titleStay = [...new Set(names)].join(' → ') || m.place;
		if (m.underway) lede = onTheWay(m, m.underway, legs);
		else if (m.stay) lede = `${countryName(m.country, countries)}. ${stayLine(m, m.stay)}`;
		else if (m.place !== '' && m.nextStay) lede = `Between stays. Next: ${stayName(m.nextStay)}.`;
		else lede = 'Between stays today.';
	} else if (m.phase === 'after') title = 'Back home';
	return { eyebrow, title, titleStay, lede };
}

/** The bed's own name: "Dayin hostel" from "Dayin hostel · Shanghai (East Road)"; '' when the title is just the city. */
const bedName = (stay: TripLeg): string =>
	or(stay.title, '')
		.split(' · ')
		.filter((x) => x.replace(/\s*\([^)]*\)\s*$/, '').trim() !== stayName(stay))
		.join(' · ');

/** A step of the day as one line of the list at the top of a travel day. */
export interface StepLine {
	id: string;
	kind: DayStep<TripLeg>['kind'];
	state: DayStep<TripLeg>['state'];
	/** Clock time or stamp, '' when there is none; `by`: it is the latest time, not the time. */
	time: string;
	by: boolean;
	/** A flight or a transfer (not a ticket or a note). */
	moving: boolean;
	offset: number | null;
	title: string;
	detail: string;
}

/** The day in order, one line each: "by 12:00 Check out", "16:38 Train", "Tonight: the hostel". */
export function stepLines(m: Model, legs: readonly TripLeg[]): StepLine[] {
	const left = m.steps.find((s) => s.kind === 'leave')?.leg;
	const bed = m.steps.find((s) => s.kind === 'bed')?.leg;
	const newBedOnly = left !== undefined && bed !== undefined && sameCity(left, bed);
	return m.steps.map(({ kind, leg, state, day }) => {
		const off = legOffsets(leg, legs);
		const moving = leg.type === 'flight' || leg.type === 'transport';
		const base = { id: leg.id, kind, state, moving };
		if (kind === 'leave') {
			const ends = dayKey(or(leg.end, leg.start ?? '')) === m.today;
			return {
				...base,
				time: ends ? or(leg.checkOut, '') : '',
				by: true,
				offset: off.start,
				title: newBedOnly
					? 'Check out'
					: dayKey(leg.start) === dayKey(leg.end ?? leg.start)
						? `Leave ${stayName(leg)}`
						: `Check out of ${stayName(leg)}`,
				detail: bedName(leg),
			};
		}
		if (kind === 'bed') {
			const noBed = dayKey(leg.start) === dayKey(leg.end ?? leg.start);
			return {
				...base,
				time: '',
				by: false,
				offset: off.start,
				title: noBed
					? `Stop in ${stayName(leg)}, no bed`
					: `${day === m.today ? 'Sleep' : `Next bed, ${fmtDay(day)},`} in ${stayName(leg)}`,
				detail: bedName(leg),
			};
		}
		const zone = tzLabel(off.end);
		const arrives =
			timeOf(leg.end) === '' || leg.type === 'ticket'
				? ''
				: `arrives ${dayKey(leg.end) === dayKey(leg.start) ? '' : `${fmtDay(leg.end)} `}${timeOf(leg.end)}${zone === '' ? '' : ` ${zone}`}`;
		const route = [leg.fromName, leg.toName].filter((x) => (x ?? '') !== '').join(' → ');
		const name =
			leg.type === 'flight'
				? `Flight ${or(leg.flight, '')}`.trim()
				: or(leg.title, or(leg.mode, 'Transfer'));
		return {
			...base,
			// the clock of a move that left yesterday would read as today's
			time: dayKey(leg.start) === m.today ? timeOf(leg.start) : '',
			by: false,
			offset: off.start,
			title: name,
			detail: [leg.type === 'flight' || (leg.title ?? '') === '' ? route : '', arrives]
				.filter((x) => x !== '')
				.join(' · '),
		};
	});
}

/** "Next flight", "Next train", "Next bus": what the block at the top of Today is called. */
export function moveTitle(l: TripLeg): string {
	if (l.type === 'flight') return 'Next flight';
	const kind = /flight|train|bus/i.exec(l.mode ?? '')?.[0].toLowerCase();
	return `Next ${kind ?? 'move'}`;
}

/** "CKG → CNX · Sat 2 Jan", for the line that keeps the next flight in sight under a train. */
export const flightLine = (l: TripLeg): string =>
	[l.from && l.to ? `${l.from} → ${l.to}` : or(l.flight, or(l.title, '')), fmtDay(l.start)]
		.filter((x) => x !== '')
		.join(' · ');

/** The chip of the next flight, train or bus: "in 15 days", "tomorrow", "in 3 h 05 min" or "today" (old countdown()). */
export function countdown(
	fl: TripLeg,
	legs: readonly TripLeg[],
	clock: TripClock,
	pinned: boolean,
	ms: number,
): string {
	const n = diffDays(clock.today, dayKey(fl.start));
	const t = timeOf(fl.start);
	// the real instant, so it is right whatever zone this device is in
	const at = instantOf(fl.start, legOffsets(fl, legs).start);
	const soon = !pinned && at > ms && at - ms < 12 * 36e5;
	if (n > 1) return `in ${String(n)} days`;
	// a red-eye after midnight is hours away, not "tomorrow"
	if (n === 1 && !soon) return 'tomorrow';
	if (t === '' || pinned) return 'today';
	const mins = Number.isFinite(at)
		? Math.round((at - ms) / 6e4)
		: Number(t.slice(0, 2)) * 60 +
			Number(t.slice(3, 5)) -
			(Number(clock.now.slice(11, 13)) * 60 + Number(clock.now.slice(14, 16)));
	return mins > 0 ? `in ${String(Math.floor(mins / 60))} h ${pad(mins % 60)} min` : 'today';
}

/** "Only today", "Last day", "Until 24 Dec · 3 more days". */
export const kindLabel = (h: OnDay<TodayPlace>): string =>
	h.kind === 'only'
		? 'Only today'
		: h.kind === 'last'
			? 'Last day'
			: `Until ${fmtShort(h.to)} · ${plural(h.left, 'more day')}`;

/** " · in Osaka, a day trip" when the event is not in the city you sleep in. */
export const elsewhere = (h: OnDay<TodayPlace>): string =>
	h.reach === 'here' ? '' : ` · in ${h.place.cityName}${h.reach === 'near' ? ', a day trip' : ''}`;

/** "Sat 26 Dec – 28 Dec" (bold part) and " · in 3 days · a day trip from Kyoto · stop not fixed". */
export function upcomingWhen(
	u: Upcoming<TodayPlace, TripLeg>,
	today: string,
): { date: string; rest: string } {
	return {
		date: `${fmtDay(u.date)}${u.to !== u.date ? ` – ${fmtShort(u.to)}` : ''}`,
		rest: ` · ${inDays(today, u.date)}${u.reach === 'here' ? '' : ` · a day trip from ${stayName(u.stay)}`}${u.open ? ' · stop not fixed' : ''}`,
	};
}

/** Cards in the cities of a stay and how many of them are Must (old cityCards). */
export function cityCards(
	places: readonly TodayPlace[],
	cities: readonly string[],
): { n: number; must: number } {
	const xs = places.filter((p) => cities.includes(p.city));
	return { n: xs.length, must: xs.filter((p) => p.verdict === 'must').length };
}

/** Markdown in a tldr as plain text (the compact card shows no links or emphasis). */
export const plainMd = (s: string): string =>
	s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '');

/** "20 Nov 2026" from the asked date. */
export const askedLabel = (a: Pick<Answer, 'asked'>): string =>
	`${fmtShort(a.asked)} ${a.asked.slice(0, 4)}`;

/** The first non-empty line of a task note: Today shows a one-line summary, the To do page the whole note. */
export const firstLine = (s: string): string =>
	s
		.split('\n')
		.map((x) => x.trim())
		.find((x) => x !== '') ?? '';
