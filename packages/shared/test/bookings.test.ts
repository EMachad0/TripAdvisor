// Bookings read from the legs (src/trip/bookings.ts): what is booked, which card it books, and what it cost.
import { describe, expect, test } from 'vitest';
import {
	bookedLegs,
	bookedPlaces,
	bookingCost,
	bookingFacts,
	bookingMoney,
	bookingOfPlace,
	isSettled,
	legLabel,
	legsOfPlace,
	legsSorted,
	RATES,
	type Leg,
} from '../src/trip.ts';

const TRAIN: Leg = {
	id: 'g12',
	type: 'transport',
	status: 'booked',
	title: 'Train G12 Shanghai → Beijing',
	start: '2026-12-13T10:00',
	end: '2026-12-13T14:24',
	place: 'fuxing-train-shanghai-beijing',
	bookedOn: '2026-11-30',
	via: 'Trip.com',
	price: 740,
	currency: 'CNY',
	priceBRL: 618,
	order: 9.5,
};
const SHANGHAI: Leg = {
	id: 'cn-shanghai-2',
	type: 'stay',
	status: 'planned',
	title: 'Shanghai · weekend',
	start: '2026-12-11',
	end: '2026-12-13',
	order: 9,
};
const BEIJING: Leg = {
	id: 'cn-beijing',
	type: 'stay',
	status: 'planned',
	title: 'Beijing',
	start: '2026-12-13',
	end: '2026-12-16',
	order: 10,
};
const HOSTEL: Leg = {
	id: 'cn-shanghai',
	type: 'stay',
	status: 'booked',
	title: 'Shanghai · Dayin Hostel',
	country: 'china',
	start: '2026-12-06',
	end: '2026-12-09',
	place: 'dayin-hostel',
	bookedOn: '2026-11-24',
	price: 319,
	currency: 'CNY',
};
const LEGS = [BEIJING, TRAIN, HOSTEL, SHANGHAI];

/** The hostel has no amount charged in R$: its price at the current rate, to the cent. */
const HOSTEL_BRL = Math.round(319 * (RATES['CNY'] ?? 0) * 100) / 100;

describe('bookings', () => {
	test('a train sits between the stay it leaves and the stay it reaches', () => {
		expect(legsSorted(LEGS).map((l) => l.id)).toEqual([
			'cn-shanghai',
			'cn-shanghai-2',
			'g12',
			'cn-beijing',
		]);
	});

	test('booked legs, and the cards they book', () => {
		expect(bookedLegs(LEGS).map((l) => l.id)).toEqual(['cn-shanghai', 'g12']);
		expect([...bookedPlaces(LEGS).keys()]).toEqual([
			'dayin-hostel',
			'fuxing-train-shanghai-beijing',
		]);
		expect(bookingOfPlace(LEGS, 'fuxing-train-shanghai-beijing')?.id).toBe('g12');
		expect(bookingOfPlace(LEGS, 'yu-garden')).toBeNull();
		// a leg that names a card but is not booked does not book the card
		const planned = [{ ...TRAIN, status: 'planned' }];
		expect(bookingOfPlace(planned, 'fuxing-train-shanghai-beijing')).toBeNull();
		expect(legsOfPlace(planned, 'fuxing-train-shanghai-beijing')).toHaveLength(1);
		expect(legsOfPlace(LEGS, '')).toEqual([]);
	});

	test('settled: booked, nothing to book on the day, or called off', () => {
		expect(
			['booked', 'onday', 'cancelled', 'planned', 'tbd', 'later', undefined].map((status) =>
				isSettled({ status }),
			),
		).toEqual([true, true, true, false, false, false, false]);
	});

	test('what it cost: the amount charged in R$ when known, else a rough conversion', () => {
		expect(bookingCost(TRAIN)).toEqual({ amount: 740, currency: 'CNY', brl: 618, estimate: false });
		expect(bookingCost(HOSTEL)).toEqual({
			amount: 319,
			currency: 'CNY',
			brl: HOSTEL_BRL,
			estimate: true,
		});
		expect(bookingCost({ priceBRL: 999 })).toEqual({
			amount: 999,
			currency: 'BRL',
			brl: 999,
			estimate: false,
		});
		expect(bookingCost(BEIJING)).toBeNull();
	});

	test('money lines: a bed counts against the bed budget, the rest are fixed costs', () => {
		expect(bookingMoney(LEGS).map((b) => [b.id, b.kind, b.date, b.cost.brl, b.title])).toEqual([
			['leg:cn-shanghai', 'bed', '2026-11-24', HOSTEL_BRL, 'Shanghai · Dayin Hostel'],
			['leg:g12', 'fixed', '2026-11-30', 618, 'Train G12 Shanghai → Beijing'],
		]);
		// not booked: no line, whatever price it carries
		expect(bookingMoney([{ ...TRAIN, status: 'planned' }])).toEqual([]);
	});

	test('labels and facts', () => {
		expect(legLabel(TRAIN)).toBe('Train G12 Shanghai → Beijing');
		expect(legLabel({ type: 'flight', flight: 'TK216', from: 'GRU', to: 'IST' })).toBe(
			'TK216 · GRU → IST',
		);
		expect(legLabel({ type: 'transport', fromName: 'Kyoto', toName: 'Osaka' })).toBe(
			'Kyoto → Osaka',
		);
		expect(legLabel({ type: 'stay' })).toBe('Stay');
		expect(bookingFacts(TRAIN)).toEqual({ on: '2026-11-30', via: 'Trip.com' });
		expect(bookingFacts(BEIJING)).toEqual({ on: '', via: '' });
	});
});
