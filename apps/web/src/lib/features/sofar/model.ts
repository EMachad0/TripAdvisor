// "So far" (Trip > So far): the trip told city by city, for someone looking at the phone over the traveler's
// shoulder. It is built from the stays behind the traveler (@atr/shared/trip journey.ts), so it works when nothing is
// ticked; the ticks add the places. What it leaves out, because the page is handed to other people: where the
// traveler sleeps, booking details, and cards tagged `adult`. Pure.
import {
	dayKey,
	diffDays,
	inDays,
	km,
	type JourneyStop,
	type Ride,
	type RideKind,
} from '@atr/shared/trip';
import type { ContentPayload, ContentPlace, ImageSet, RouteModelLeg } from '#lib/content/types.js';
import { dateSpan } from '#lib/features/citymap/model.js';
import { areaOf, locateCity, nameStop } from '#lib/features/routemap/cities.js';
import type { TripJourney } from '#lib/features/routemap/trip-legs.js';
import { fmtDay, plural } from '#lib/features/trip/format.js';
import type { TripLeg } from '#lib/features/trip/types.js';

type Content = Pick<ContentPayload, 'areas' | 'places' | 'hubs'>;
type Stop = JourneyStop<TripLeg>;

/** One flight or train, or a layover between two of them. */
export interface Step {
	id: string;
	kind: RideKind | 'layover';
	/** "Night train", "Plane", "Layover in Singapore". */
	label: string;
	/** "Shanghai Hongqiao → Beijing South". */
	way: string;
	/** "4 h 24 min"; '' when a time is missing. */
	time: string;
}

export interface City {
	id: string;
	/** The section's anchor. */
	anchor: string;
	name: string;
	local: string | null;
	lang: string | undefined;
	country: string;
	flag: string;
	photo: ImageSet | null;
	/** Its area page, when there is one. */
	area: string | null;
	/** "6 – 13 Dec"; '' while the plan leaves them open. */
	dates: string;
	/** Nights slept there so far, or to come; null while open. */
	nights: number | null;
	here: boolean;
	/** From the route plan: no stay yet. */
	planned: boolean;
	steps: Step[];
	been: ContentPlace[];
}

export interface Total {
	key: 'days' | 'nights' | 'cities' | 'countries' | 'trains' | 'flights' | 'km';
	value: string;
	label: string;
}

export interface Story {
	phase: TripJourney['phase'];
	title: string;
	accent: string;
	/** Where the traveler is, in one sentence; '' with nothing to say. */
	lede: string;
	/** The train or plane the traveler is on. */
	ride: { step: Step; from: string; to: string; arr: number | null; offset: number } | null;
	chapters: City[];
	/** The next city, and "tomorrow" or "in 3 days". */
	next: (City & { when: string }) | null;
	later: City[];
	totals: Total[];
}

const RIDE: Readonly<Record<RideKind, string>> = {
	plane: 'Plane',
	train: 'Train',
	bus: 'Bus',
	ferry: 'Ferry',
	car: 'Car',
	other: 'Transfer',
};

/** "4 h 24 min", "40 min"; '' when either end has no time. */
export function duration(r: { dep: number | null; arr: number | null }): string {
	if (r.dep === null || r.arr === null || r.arr <= r.dep) return '';
	const min = Math.round((r.arr - r.dep) / 6e4);
	const h = Math.floor(min / 60);
	const m = min % 60;
	return [h > 0 ? `${String(h)} h` : '', m > 0 ? `${String(m)} min` : ''].filter(Boolean).join(' ');
}

const end = (name: string | undefined, code: string | undefined): string =>
	(name ?? code ?? '').replace(/\s*\([^)]*\)\s*$/, '');

export function rideStep(r: Ride<TripLeg>): Step {
	const from = end(r.leg.fromName, r.leg.from);
	const to = end(r.leg.toName, r.leg.to);
	const timed = r.dep !== null && r.arr !== null;
	return {
		id: r.leg.id,
		kind: r.kind,
		label: r.kind === 'train' && r.overnight ? 'Night train' : RIDE[r.kind],
		way: [from, to].filter((x) => x !== '').join(' → '),
		time: timed && r.leg.end !== undefined && r.leg.end !== '' ? duration(r) : '',
	};
}

const isAdult = (p: ContentPlace): boolean => p.tags.includes('adult');
const isStay = (p: ContentPlace): boolean => p.category === 'stay';

/** The city's photo: its area card's, else one of a place ticked there, else any place's. */
function photoOf(content: Content, stop: Stop, been: readonly ContentPlace[]): ImageSet | null {
	const area = areaOf(content.areas, stop.country, stop.city);
	if (area?.image) return area.image;
	const here = content.places.filter(
		(p) => p.country === stop.country && stop.cities.includes(p.city) && !isStay(p) && !isAdult(p),
	);
	return [...been, ...here].find((p) => p.card.cover !== null)?.card.cover ?? null;
}

/**
 * The ticked places per stop, in the order they were ticked: a place in a city slept in goes with that city (the
 * visit the tick's day falls in, else the first), any other (a day trip) with the stop of that day.
 */
export function beenByStop(
	stops: readonly Stop[],
	places: readonly ContentPlace[],
	visited: readonly { id: string; at: string }[],
): Map<string, ContentPlace[]> {
	const out = new Map<string, ContentPlace[]>();
	const byId = new Map(places.map((p) => [p.id, p]));
	const holds = (s: Stop, day: string): boolean =>
		s.start !== null && s.end !== null && s.start <= day && day <= s.end;
	for (const { id, at } of [...visited].sort((a, b) => a.at.localeCompare(b.at))) {
		const p = byId.get(id);
		if (p === undefined || isStay(p) || isAdult(p)) continue;
		const day = dayKey(at);
		const inCity = stops.filter((s) => s.country === p.country && s.cities.includes(p.city));
		const stop =
			inCity.find((s) => holds(s, day)) ??
			inCity[0] ??
			stops.findLast((s) => s.country === p.country && holds(s, day));
		if (stop === undefined) continue;
		const list = out.get(stop.id);
		if (list) list.push(p);
		else out.set(stop.id, [p]);
	}
	return out;
}

const WORDS = [
	'no',
	'one',
	'two',
	'three',
	'four',
	'five',
	'six',
	'seven',
	'eight',
	'nine',
	'ten',
	'eleven',
	'twelve',
	'thirteen',
	'fourteen',
	'fifteen',
	'sixteen',
	'seventeen',
	'eighteen',
	'nineteen',
	'twenty',
] as const;
const word = (n: number): string => WORDS[n] ?? String(n);

/** A stay can cover two towns (Kyoto and Osaka), and a town can be slept in twice. */
const townsOf = (cities: readonly { stop: Stop }[]): number =>
	new Set(cities.flatMap(({ stop: s }) => s.cities.map((c) => `${s.country}/${c}`))).size;

/** "five cities in China", "seven cities in four countries". */
function span(cities: readonly { stop: Stop; city: City }[]): string {
	const names = [...new Set(cities.map((c) => c.city.country))];
	const n = townsOf(cities);
	const where = names.length === 1 ? (names[0] ?? '') : `${word(names.length)} countries`;
	return `${word(n)} ${n === 1 ? 'city' : 'cities'} in ${where}`;
}

/** Kilometres between the cities in the order they were reached, to the nearest 100; null when one has no place. */
export function straightKm(
	points: readonly ({ lat: number; lng: number } | null)[],
): number | null {
	if (points.length < 2) return null;
	let sum = 0;
	for (const [i, b] of points.entries()) {
		const a = points[i - 1];
		if (b === null || a === null) return null;
		if (a !== undefined) sum += km(a, b);
	}
	return Math.round(sum / 100) * 100;
}

export function story(
	j: TripJourney,
	countries: readonly RouteModelLeg[],
	content: Content,
	visited: readonly { id: string; at: string }[],
): Story {
	const { today } = j;
	const begun = j.stops.filter((s) => s.state !== 'ahead');
	const been = beenByStop(begun, content.places, visited);
	const flagOf = (id: string): { name: string; flag: string } =>
		countries.find((c) => c.id === id) ?? { name: id, flag: '' };

	// A layover is no city slept in: it is told as part of the way to the next one.
	const cities: { stop: Stop; city: City }[] = [];
	let way: Step[] = [];
	for (const s of j.stops) {
		const name = nameStop(content, s);
		way.push(...s.rides.map(rideStep));
		if (s.nights === 0) {
			way.push({
				id: s.id,
				kind: 'layover',
				label: `Layover in ${name}`,
				way: '',
				time: '',
			});
			continue;
		}
		const area = areaOf(content.areas, s.country, s.city);
		const places = been.get(s.id) ?? [];
		const country = flagOf(s.country);
		const local =
			area?.name_local ??
			content.places.find((p) => p.country === s.country && p.city === s.city && p.id === s.city)
				?.name_local ??
			null;
		cities.push({
			stop: s,
			city: {
				id: s.id,
				anchor: `city-${s.id.replace(/[^a-z0-9]+/g, '-')}`,
				name,
				local,
				lang: content.places.find((p) => p.country === s.country)?.card.lang,
				country: country.name,
				flag: country.flag,
				photo: photoOf(content, s, places),
				area: area?.id ?? null,
				dates: s.start === null ? '' : dateSpan(s.start, s.end ?? undefined),
				nights:
					s.state === 'here' && s.start !== null ? Math.max(0, diffDays(s.start, today)) : s.nights,
				here: s.state === 'here',
				planned: s.source === 'plan',
				steps: way,
				been: places,
			},
		});
		way = [];
	}

	const done = cities.filter((x) => x.stop.state !== 'ahead');
	const chapters = done.map((x) => x.city);
	const ahead = cities.filter((x) => x.stop.state === 'ahead');
	const first = ahead[0];
	const next = first
		? { ...first.city, when: first.stop.start === null ? '' : inDays(today, first.stop.start) }
		: null;
	const nameAt = (s: Stop | null): string => (s === null ? '' : nameStop(content, s));

	const m = j.moving;
	const ride = m
		? {
				step: rideStep(m.ride),
				from: m.from ? nameAt(m.from) : 'home',
				to: m.to ? nameAt(m.to) : 'home',
				arr: m.ride.arr,
				offset: j.offset,
			}
		: null;

	let title = 'So far';
	let accent = chapters.length > 0 ? span(done) : 'on the way';
	let lede = '';
	if (j.phase === 'none') accent = 'nothing yet';
	else if (j.phase === 'before') {
		title = 'Soon';
		accent = span(cities);
		if (next && first && first.stop.start !== null)
			lede = `It starts in ${next.name} on ${fmtDay(first.stop.start)}, ${next.when}.`;
	} else if (j.phase === 'after') {
		title = 'The whole trip';
		lede = `${dateSpan(done[0]?.stop.start ?? undefined, done.at(-1)?.stop.end ?? undefined)}. Home again.`;
	} else if (j.here) {
		const by = first?.stop.rides.at(-1)?.kind;
		const how = by === undefined || by === 'other' ? '' : ` by ${by}`;
		lede = `Now in ${nameAt(j.here)}.${next ? ` Next is ${next.name}, ${next.when}${how}.` : ''}`;
	} else if (j.place !== '' && next) lede = `In ${end(j.place, '')}, on the way to ${next.name}.`;

	return {
		phase: j.phase,
		title,
		accent,
		lede,
		ride,
		chapters,
		next,
		later: ahead.slice(1).map((x) => x.city),
		totals: totalsOf(j, begun, done, content),
	};
}

/** Counted from the first day abroad. A total that would be zero is left out. */
function totalsOf(
	j: TripJourney,
	begun: readonly Stop[],
	done: readonly { stop: Stop; city: City }[],
	content: Content,
): Total[] {
	const start = begun[0]?.start;
	if (start === undefined || start === null || done.length === 0) return [];
	const last = j.phase === 'after' ? (begun.at(-1)?.end ?? j.today) : j.today;
	const steps = done.flatMap((x) => x.city.steps);
	const count = (k: Step['kind']): number => steps.filter((s) => s.kind === k).length;
	const nights = done.reduce((n, x) => n + (x.city.nights ?? 0), 0);
	const dist = straightKm(
		begun.map((s) => locateCity(content, s.country, s.city, { stays: s.stays })),
	);
	const cities = townsOf(done);
	const countries = new Set(done.map((x) => x.stop.country)).size;
	const total = (key: Total['key'], n: number, one: string, many = `${one}s`): Total[] =>
		n === 0 ? [] : [{ key, value: String(n), label: n === 1 ? one : many }];
	return [
		...total('days', diffDays(start, last) + 1, 'day in Asia', 'days in Asia'),
		...total('nights', nights, 'night'),
		...total('cities', cities, 'city', 'cities'),
		...total('countries', countries, 'country', 'countries'),
		...total('trains', count('train'), 'train'),
		...total('flights', count('plane'), 'flight'),
		...(dist === null || dist === 0
			? []
			: [
					{
						key: 'km' as const,
						value: `≈ ${dist.toLocaleString('en-GB')}`,
						label: 'km, city to city',
					},
				]),
	];
}

/** "7 nights", "Tonight is the first night", "2 nights so far". */
export function nightsText(c: City): string {
	if (c.nights === null) return 'nights open';
	if (!c.here) return plural(c.nights, 'night');
	return c.nights === 0 ? 'just arrived' : `${plural(c.nights, 'night')} so far`;
}
