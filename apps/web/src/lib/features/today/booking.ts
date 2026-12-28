// "Book ahead" on Today: what still has to be booked, and by when, so nothing is missed by forgetting it.
// Four kinds: a stay with no bed booked (nowhere to sleep), a flight not bought, a train or ticket leg still to
// book, and a picked card that needs a ticket or a reservation. Each gets a "book by" day; the list is sorted by it.
//
// Nothing here is stored. A row leaves the list when the thing it is about changes:
// - a leg is booked (its status), which also books the card it names (`place`);
// - a card is called Skip, or ticked as been; a card not called yet also leaves when its city card is Skip.
// Recording a booking is one write to one leg (bookingTarget), from the ✓ on a row. Pure: today comes in.
import {
	addDays,
	bookedPlaces,
	dayKey,
	diffDays,
	isSettled,
	legLabel,
	legsSorted,
	stayCities,
	stayName,
} from '@atr/shared/trip';
import { fmtDay, plural } from '../trip/format.ts';
import type { TripLeg } from '../trip/types.ts';
import type { TodayPlace } from './model.ts';

/** Days before check-in to book an ordinary bed. */
export const BED_LEAD = 7;
/** Days before check-in when a night falls in a peak (New Year's Eve, Lunar New Year): beds sell out. */
export const PEAK_LEAD = 30;
/** Days before a flight that is not bought yet. */
export const FLIGHT_LEAD = 21;
/** Days before a train, bus or ticket leg that is still to book. */
export const MOVE_LEAD = 7;
/** A row whose book-by day is this close (or past) is "due"; the rest go under "Later". */
export const SOON_DAYS = 7;

/** Nights when beds sell out and cost more. `countries` null: everywhere. */
export const PEAKS: readonly {
	from: string;
	to: string;
	label: string;
	countries: readonly string[] | null;
}[] = [
	{ from: '2026-12-31', to: '2026-12-31', label: 'New Year’s Eve', countries: null },
	{
		from: '2027-02-04',
		to: '2027-02-09',
		label: 'Lunar New Year',
		countries: ['china', 'hong-kong', 'korea', 'singapore'],
	},
];

export type BookKind = 'bed' | 'flight' | 'move' | 'place';
export type BookTone = 'late' | 'soon' | 'later';

export interface BookItem {
	kind: BookKind;
	/** Leg id (bed, flight, move) or place id (place). */
	id: string;
	/** The itinerary leg the row is about, or the one a booking of this card completes; null: none yet. */
	legId: string | null;
	/** The card the row is about, or the card its leg names; null: no card. */
	placeId: string | null;
	title: string;
	/** "2 nights from Wed 9 Dec · New Year’s Eve · stop not fixed". */
	detail: string;
	/** The day it is used: check-in, take-off or the visit. */
	on: string;
	/** Book by this day. */
	by: string;
	/** "Book today", "Book by Wed 2 Dec · 7 days left", "Check-in tomorrow". */
	label: string;
	tone: BookTone;
	/** Booking is only recommended (a card), not required. */
	optional: boolean;
	/** `by` is a fixed closing day of the card (a lottery, an early price), not a rule of thumb. */
	fixed: boolean;
	/** The curator's booking hint of a card; '' when there is none. */
	hint: string;
}

const isYmd = (s: string | undefined): s is string =>
	s !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The peak a stay's nights fall in (check-in night up to the night before checkout), else null. */
export function peakOf(leg: TripLeg): string | null {
	const from = dayKey(leg.start);
	const last = addDays(dayKey(leg.end ?? leg.start), -1);
	for (const p of PEAKS) {
		if (p.countries !== null && !p.countries.includes(leg.country ?? '')) continue;
		if (from <= p.to && last >= p.from) return p.label;
	}
	return null;
}

function labelOf(
	kind: BookKind,
	today: string,
	on: string,
	by: string,
): { label: string; tone: BookTone } {
	const toUse = diffDays(today, on);
	const left = diffDays(today, by);
	if (kind === 'bed' && toUse <= 2) {
		return {
			label:
				toUse <= 0
					? 'Tonight: no bed booked'
					: toUse === 1
						? 'Check-in tomorrow: no bed yet'
						: 'Check-in in 2 days: no bed yet',
			tone: 'late',
		};
	}
	if (left < 0) return { label: `Book now · was due ${fmtDay(by)}`, tone: 'late' };
	if (left === 0) return { label: 'Book today', tone: 'late' };
	if (left === 1) return { label: 'Book by tomorrow', tone: 'soon' };
	return {
		label: `Book by ${fmtDay(by)} · ${plural(left, 'day')} left`,
		tone: left <= SOON_DAYS ? 'soon' : 'later',
	};
}

/** Statuses that put a train, bus or ticket leg on the list (a leg with no status is a plain note of a move). */
const TO_BOOK = new Set(['planned', 'later', 'tbd']);

/** Unbooked stays (a bed for at least one night), flights, and train or ticket legs still ahead. */
export function legItems(legs: readonly TripLeg[], today: string): BookItem[] {
	const out: BookItem[] = [];
	for (const l of legsSorted(legs)) {
		const start = dayKey(l.start);
		if (!isYmd(start) || isSettled(l)) continue;
		const open = l.status === 'tbd' ? ' · stop not fixed' : '';
		const link = { legId: l.id, placeId: l.place !== undefined && l.place !== '' ? l.place : null };
		if (l.type === 'stay') {
			const end = dayKey(l.end ?? l.start);
			const nights = diffDays(start, end);
			if (nights < 1 || end <= today) continue;
			const peak = peakOf(l);
			const by = addDays(start, -(peak === null ? BED_LEAD : PEAK_LEAD));
			// a stay you are already in counts from tonight
			const on = start < today ? today : start;
			out.push({
				kind: 'bed',
				id: l.id,
				...link,
				title: `No bed in ${stayName(l)}`,
				detail: `${plural(nights, 'night')} from ${fmtDay(start)}${peak === null ? '' : ` · ${peak}, beds sell out`}${open}`,
				on,
				by,
				...labelOf('bed', today, on, by),
				optional: false,
				fixed: false,
				hint: '',
			});
		} else if (l.type === 'flight') {
			if (start < today) continue;
			const by = addDays(start, -FLIGHT_LEAD);
			const route = l.from && l.to ? `${l.from} → ${l.to}` : stayName(l);
			out.push({
				kind: 'flight',
				id: l.id,
				...link,
				title: `Flight not bought: ${route}`,
				detail: `${fmtDay(start)}${l.fromName && l.toName ? ` · ${l.fromName} to ${l.toName}` : ''}${open}`,
				on: start,
				by,
				...labelOf('flight', today, start, by),
				optional: false,
				fixed: false,
				hint: '',
			});
		} else if ((l.type === 'transport' || l.type === 'ticket') && TO_BOOK.has(l.status ?? '')) {
			if (start < today) continue;
			const by = addDays(start, -MOVE_LEAD);
			out.push({
				kind: 'move',
				id: l.id,
				...link,
				title: `Not booked: ${legLabel(l)}`,
				detail: `${fmtDay(start)}${l.fromName && l.toName ? ` · ${l.fromName} to ${l.toName}` : ''}${open}`,
				on: start,
				by,
				...labelOf('move', today, start, by),
				optional: false,
				fixed: false,
				hint: '',
			});
		}
	}
	return out;
}

/** The day you could first use a card: a dated card's first day inside a stay in its city, else that stay's first day ahead. */
function visitOf(p: TodayPlace, stays: readonly TripLeg[], today: string): string | null {
	for (const s of stays) {
		if (!stayCities(s).includes(p.city)) continue;
		const lo = [dayKey(s.start), today].sort().at(-1) ?? today;
		const hi = dayKey(s.end ?? s.start);
		if (hi < today) continue;
		if (p.days.length === 0) return lo;
		for (const r of p.days) {
			const d = r.from > lo ? r.from : lo;
			if (d <= hi && (r.open === true || d <= r.to)) return d;
		}
	}
	return null;
}

export interface PlaceRules {
	/** Cards ticked as been. */
	visited?: ReadonlySet<string>;
	/** City ids whose city card is called Skip: their cards not called yet are left out. */
	skippedCities?: ReadonlySet<string>;
}

/**
 * Cards that need booking: Must and Maybe picks with a booking rule, plus any card not skipped whose booking has a
 * fixed deadline (an early price, a lottery), so a new card with a closing date is not missed before it is swiped.
 *
 * Left out, each read from where it is recorded (nothing is copied here):
 * - a card called Skip (the latest call), and a card not called yet in a city whose city card is Skip;
 * - a card ticked as been;
 * - a card a booked leg names (`place`): booking the leg books the card;
 * - a stay card once every stay ahead in its city has a bed (or needs none);
 * - a card an unbooked leg already names: that leg's own row stands for it.
 */
export function placeItems(
	places: readonly TodayPlace[],
	legs: readonly TripLeg[],
	today: string,
	{ visited = new Set<string>(), skippedCities = new Set<string>() }: PlaceRules = {},
): BookItem[] {
	const sorted = legsSorted(legs);
	const stays = sorted.filter((l) => l.type === 'stay' && isYmd(dayKey(l.start)));
	const booked = bookedPlaces(legs);
	const named = new Set(
		sorted.filter((l) => !isSettled(l)).flatMap((l) => (l.place ? [l.place] : [])),
	);
	/** The first stay ahead in the city that still needs a bed. */
	const openStay = (city: string): TripLeg | null =>
		stays.find(
			(s) =>
				stayCities(s).includes(city) &&
				!isSettled(s) &&
				dayKey(s.end ?? s.start) > today &&
				diffDays(dayKey(s.start), dayKey(s.end ?? s.start)) >= 1,
		) ?? null;
	const out: BookItem[] = [];
	for (const p of places) {
		const b = p.booking;
		if (b.level === 'none' || visited.has(p.id) || p.verdict === 'skip') continue;
		if (booked.has(p.id) || named.has(p.id)) continue;
		const hard = isYmd(b.deadline) ? b.deadline : null;
		if (p.verdict === null && (hard === null || skippedCities.has(p.city))) continue;
		const bed = p.category === 'stay' ? openStay(p.city) : null;
		if (p.category === 'stay' && bed === null) continue;
		// a bed is needed from the first night without one, not from the first stay in the city
		const bedDay = dayKey(bed?.start);
		const visit = bed !== null ? (bedDay > today ? bedDay : today) : visitOf(p, stays, today);
		if (visit === null) continue;
		const by = hard ?? addDays(visit, -(b.lead_days ?? 0));
		const hint = b.lead_time ?? '';
		out.push({
			kind: 'place',
			id: p.id,
			legId: bed?.id ?? null,
			placeId: p.id,
			title: p.name,
			detail: `${p.cityName} · ${fmtDay(visit)}${p.verdict === null ? ' · not called yet' : ''}${hint === '' ? '' : ` · ${hint}`}`,
			on: visit,
			by,
			...labelOf('place', today, visit, by),
			optional: b.level === 'recommended',
			fixed: hard !== null,
			hint,
		});
	}
	return out;
}

/** Everything to book, by book-by day (required before recommended, then the sooner use). */
export function bookingList(
	input: {
		legs: readonly TripLeg[];
		places: readonly TodayPlace[];
		today: string;
	} & PlaceRules,
): BookItem[] {
	const { legs, places, today, visited, skippedCities } = input;
	return [
		...legItems(legs, today),
		...placeItems(places, legs, today, {
			...(visited === undefined ? {} : { visited }),
			...(skippedCities === undefined ? {} : { skippedCities }),
		}),
	].sort(
		(a, b) =>
			a.by.localeCompare(b.by) ||
			Number(a.optional) - Number(b.optional) ||
			a.on.localeCompare(b.on),
	);
}

/** A row of the list: a thing to book and, for a missing bed, the hostels picked for it. */
export interface BookRow extends BookItem {
	options: BookItem[];
	/** It cannot wait: it is used within a week, or its fixed closing day is within a week. */
	pressing: boolean;
}

/** Rows shown on a phone before "See all". */
export const FIRST_ROWS = 3;

/**
 * bookingList as Today shows it: one row per missing bed with its candidate stays folded inside, the most urgent
 * first (what cannot wait, then required before recommended, then by book-by day; "later" rows by day alone). A
 * candidate whose own fixed
 * closing day is within a week keeps its row, so it is never folded away.
 */
export function bookingRows(items: readonly BookItem[], today: string): BookRow[] {
	const week = addDays(today, SOON_DAYS);
	const closing = (x: BookItem): boolean => x.fixed && today <= x.by && x.by <= week;
	const beds = new Set(items.flatMap((x) => (x.kind === 'bed' ? [x.id] : [])));
	const bedOf = (x: BookItem): string | null =>
		x.kind === 'place' && x.legId !== null && beds.has(x.legId) && !closing(x) ? x.legId : null;
	return items
		.filter((x) => bedOf(x) === null)
		.map((x) => ({
			...x,
			options: x.kind === 'bed' ? items.filter((y) => bedOf(y) === x.id) : [],
			pressing: closing(x) || (!x.optional && x.on <= week),
		}))
		.sort(
			(a, b) =>
				Number(b.pressing) - Number(a.pressing) ||
				Number(a.tone === 'later') - Number(b.tone === 'later') ||
				(a.tone === 'later' ? 0 : Number(a.optional) - Number(b.optional)) ||
				a.by.localeCompare(b.by) ||
				a.on.localeCompare(b.on),
		);
}

/** How many of the due rows a phone shows before "See all": three, or every one that cannot wait. */
export const firstRows = (due: readonly BookRow[]): number =>
	Math.max(FIRST_ROWS, due.filter((x) => x.pressing).length);

/** City ids whose city card is called Skip (the area round of the calls). */
export function skippedCityIds(
	areaVerdicts: Readonly<Record<string, string | undefined>>,
): Set<string> {
	return new Set(Object.entries(areaVerdicts).flatMap(([id, v]) => (v === 'skip' ? [id] : [])));
}

/**
 * Recording a booking is one write to one leg. This says which leg and what the form opens with:
 * - a leg row, or a card an open stay stands for: that leg, with Status set to Booked (and the stay card filled in);
 * - any other card: a new ticket leg on the visit day that names the card.
 * `id` null means a new leg. The values are form values (strings), laid over the leg's own.
 */
export interface BookingTarget {
	id: string | null;
	preset: Record<string, string>;
}

export function bookingTarget(
	item: BookItem,
	place: TodayPlace | null,
	today: string,
): BookingTarget {
	const booked = { status: 'booked', bookedOn: today };
	if (item.legId !== null) {
		return {
			id: item.legId,
			preset: { ...booked, ...(item.kind === 'place' ? { place: item.id } : {}) },
		};
	}
	return {
		id: null,
		preset: {
			...booked,
			type: 'ticket',
			title: place?.name ?? item.title,
			startDate: item.on,
			place: item.id,
		},
	};
}
