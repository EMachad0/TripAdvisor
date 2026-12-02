// Bookings. One record holds a booking: the itinerary leg (a flight, a stay, a train or transfer, a ticket). Its
// `status: 'booked'` says it is booked, `place` names the card it is about, and `bookedOn`, `via`, `price`,
// `currency` and `priceBRL` say when, where and for how much. Nothing else stores a booking: Book ahead, the
// to-do list, Money and the card read it from the legs through the functions here. Pure.
import { RATES } from './constants.ts';
import { dayKey } from './dates.ts';
import { legsSorted } from './legs.ts';
import type { Leg } from './types.ts';

/** Leg statuses that leave nothing to book: booked, nothing to book on the day, or called off. */
export const SETTLED_STATUSES: ReadonlySet<string> = new Set(['booked', 'onday', 'cancelled']);

export const isBooked = (l: Leg | null | undefined): boolean => l?.status === 'booked';

/** True when the leg needs nothing booked (any more). */
export const isSettled = (l: Leg | null | undefined): boolean =>
	SETTLED_STATUSES.has(l?.status ?? '');

/** The booked legs, in itinerary order. */
export const bookedLegs = <L extends Leg>(legs: readonly L[] = []): L[] =>
	legsSorted(legs).filter(isBooked);

/** Card id → the booked leg about it (the first in itinerary order when a card is booked twice). */
export function bookedPlaces<L extends Leg>(legs: readonly L[] = []): Map<string, L> {
	const out = new Map<string, L>();
	for (const l of bookedLegs(legs)) {
		if (l.place !== undefined && l.place !== '' && !out.has(l.place)) out.set(l.place, l);
	}
	return out;
}

/** Every leg about a card (booked or not), in itinerary order. */
export const legsOfPlace = <L extends Leg>(legs: readonly L[] = [], place: string): L[] =>
	place === '' ? [] : legsSorted(legs).filter((l) => l.place === place);

/** The booked leg about a card, or null. */
export const bookingOfPlace = <L extends Leg>(legs: readonly L[] = [], place: string): L | null =>
	bookedPlaces(legs).get(place) ?? null;

/** What a leg is called in a list: "GRU → IST", the stay or train title, else its kind. */
export function legLabel(l: Leg): string {
	const title = (l.title ?? '').trim();
	if (l.type === 'flight') {
		const from = l.from ?? '';
		const to = l.to ?? '';
		const route = from !== '' && to !== '' ? `${from} → ${to}` : title;
		const flight = (l.flight ?? '').trim();
		return [flight, route].filter((x) => x !== '').join(' · ') || 'Flight';
	}
	if (title !== '') return title;
	const ends = [l.fromName, l.toName].filter((x) => x !== undefined && x !== '').join(' → ');
	if (ends !== '') return ends;
	return l.type === 'stay' ? 'Stay' : l.type === 'transport' ? 'Transfer' : 'Booking';
}

export interface BookingCost {
	/** What was paid, in `currency`. */
	amount: number;
	currency: string;
	/** The same in R$: what the bank charged when it is known (`priceBRL`), else a rough conversion. */
	brl: number;
	/** True when `brl` is a rough conversion, not the amount charged. */
	estimate: boolean;
}

const finite = (v: unknown): number | null =>
	typeof v === 'number' && Number.isFinite(v) ? v : null;

/** What a booked leg cost, or null when no price was recorded. */
export function bookingCost(l: Leg): BookingCost | null {
	const price = finite(l.price);
	const paid = finite(l.priceBRL);
	if (price === null && paid === null) return null;
	const currency = l.currency !== undefined && l.currency !== '' ? l.currency : 'BRL';
	const rough = price === null ? 0 : Math.round(price * (RATES[currency] ?? 1) * 100) / 100;
	return {
		amount: price ?? paid ?? 0,
		currency: price === null ? 'BRL' : currency,
		brl: paid ?? rough,
		estimate: paid === null && currency !== 'BRL',
	};
}

/**
 * A booked leg as a line of the money pages. A bed counts against the country's bed budget (the spending log);
 * everything else (flights, trains, tickets) is a fixed cost of the trip.
 */
export interface BookingMoney<L extends Leg> {
	leg: L;
	/** `leg:<leg id>`, so a derived row never collides with a stored one. */
	id: string;
	title: string;
	kind: 'fixed' | 'bed';
	/** YYYY-MM-DD: the day it was booked, else the day it is used. */
	date: string;
	cost: BookingCost;
}

export const BOOKING_ROW_PREFIX = 'leg:';

export function bookingMoney<L extends Leg>(legs: readonly L[] = []): BookingMoney<L>[] {
	const out: BookingMoney<L>[] = [];
	for (const l of bookedLegs(legs)) {
		const cost = bookingCost(l);
		if (cost === null || l.id === undefined) continue;
		out.push({
			leg: l,
			id: `${BOOKING_ROW_PREFIX}${l.id}`,
			title: legLabel(l),
			kind: l.type === 'stay' ? 'bed' : 'fixed',
			date: dayKey(l.bookedOn) || dayKey(l.start),
			cost,
		});
	}
	return out;
}

/** "Booked 30 Nov on Trip.com" pieces, for the views to format: the day booked and where. */
export function bookingFacts(l: Leg): { on: string; via: string } {
	return { on: dayKey(l.bookedOn), via: (l.via ?? '').trim() };
}
