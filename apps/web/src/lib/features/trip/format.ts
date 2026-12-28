// Formatting and small parsers shared by the Itinerary, the Calendar and the trip forms. Ports of the helpers at
// the top of game/public/trip.js (fmtDay, fmtShort, plural, legStatus, parsePlan, linkify, the map and Uber links).
import {
	bookingCost,
	bookingFacts,
	dayKey,
	RATES_DATE,
	timeOf,
	weekday,
	type Leg,
} from '@atr/shared/trip';

export const MON = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec',
] as const;
export const MONL = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December',
] as const;
export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const monthOf = (k: string): string => MON[Number(k.slice(5, 7)) - 1] ?? '';

/** "Sun 6 Dec" from a date or a stamp; '' when there is no date. */
export function fmtDay(s: string | null | undefined): string {
	const k = dayKey(s);
	return k === ''
		? ''
		: `${WD[weekday(k)] ?? ''} ${String(Number(k.slice(8, 10)))} ${monthOf(k)}`;
}

/** "6 Dec" from a date or a stamp; '' when there is no date. */
export function fmtShort(s: string | null | undefined): string {
	const k = dayKey(s);
	return k === '' ? '' : `${String(Number(k.slice(8, 10)))} ${monthOf(k)}`;
}

/** The text, or a fallback when it is missing or empty (the old `x || 'Untitled'`). */
export const or = (s: string | null | undefined, fallback: string): string =>
	s !== undefined && s !== null && s !== '' ? s : fallback;

/** "1 night", "3 nights". */
export const plural = (n: number, w: string, ws = `${w}s`): string =>
	`${String(n)} ${n === 1 ? w : ws}`;

/** The status chips of a leg, in the old labels. */
export const STATUS = {
	booked: 'Booked',
	planned: 'To book',
	tbd: 'Not fixed',
	onday: 'On the day',
	later: 'Book later',
} as const;
export type LegStatus = keyof typeof STATUS;

const isStatus = (s: string): s is LegStatus => s in STATUS;

/** The chip a leg shows: a planned Uber, taxi, walk or metro transfer is "On the day". */
export function legStatus(l: { type?: string | undefined; status?: string | undefined; mode?: string | undefined }): string {
	const s = l.status !== undefined && l.status !== '' ? l.status : 'planned';
	return l.type === 'transport' && s === 'planned' && /uber|taxi|99|walk|metro|subway/i.test(l.mode ?? '')
		? 'onday'
		: s;
}

/** The label of a status chip (an unknown status shows as it is). */
export const statusLabel = (s: string): string => (isStatus(s) ? STATUS[s] : s);

/** One step of a transfer plan: "12:30 Request Uber"; a leading "!" marks a key step. */
export interface PlanStep {
	key: boolean;
	/** "12:30" or "Mon 12:30"; '' when the line has no time. */
	t: string;
	text: string;
}

export function parsePlan(s: string | null | undefined): PlanStep[] {
	return (s ?? '')
		.split('\n')
		.map((x) => x.trim())
		.filter((x) => x !== '')
		.map((line) => {
			const key = line.startsWith('!');
			const x = key ? line.slice(1).trim() : line;
			const m = /^((?:[A-Z][a-z]{2}\s)?\d{1,2}:\d{2})\s*[-–—·]?\s*(.*)$/.exec(x);
			return { key, t: m?.[1] ?? '', text: m ? (m[2] ?? '') : x };
		});
}

/** A link the traveler typed, made absolute ("trip.com/x" becomes "https://trip.com/x"). */
export function safeUrl(u: string | null | undefined): string {
	const s = (u ?? '').trim();
	return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

/** A URL as short link text: no scheme, no www, no trailing slash, at most 48 characters. */
export const shortUrl = (u: string): string =>
	u
		.replace(/^https?:\/\/(www\.)?/i, '')
		.replace(/\/$/, '')
		.slice(0, 48);

/** Free text split around the http(s) links in it (the old linkify). */
export type LinkPart = { kind: 'text'; text: string } | { kind: 'link'; href: string; text: string };

export function linkParts(s: string | null | undefined): LinkPart[] {
	const text = s ?? '';
	const out: LinkPart[] = [];
	let from = 0;
	for (const m of text.matchAll(/https?:\/\/[^\s<]+/g)) {
		const at = m.index;
		if (at > from) out.push({ kind: 'text', text: text.slice(from, at) });
		out.push({ kind: 'link', href: m[0], text: shortUrl(m[0]) });
		from = at + m[0].length;
	}
	if (from < text.length) out.push({ kind: 'text', text: text.slice(from) });
	return out;
}

/** A timed ride (a train): its start is the departure and its end the arrival, not "Leave by". */
export const isTimedRide = (l: { start?: string | null; end?: string | null }): boolean =>
	timeOf(l.start) !== '' && timeOf(l.end) !== '';

const enc = encodeURIComponent;
export const gmaps = (q: string): string =>
	`https://www.google.com/maps/search/?api=1&query=${enc(q)}`;
export const appleMaps = (q: string): string => `https://maps.apple.com/?q=${enc(q)}`;
/** Amap (高德) searching an address: the map for mainland China, where Google is blocked and Apple adds nothing. */
export const amapSearch = (q: string): string =>
	`https://uri.amap.com/search?keyword=${enc(q)}&src=atr&callnative=1`;
/**
 * The map buttons for an address: in mainland China (`country` "china") only Amap, since Google Maps is blocked
 * there; anywhere else, or when the country is not known, Google Maps and Apple Maps. `listing` is the Amap link of
 * the card the address belongs to (it opens the place's own page); without one, Amap searches the address.
 */
export function addressMaps(
	address: string,
	country?: string | null,
	listing?: string,
): { label: string; href: string }[] {
	return country === 'china'
		? [{ label: 'Amap 高德', href: listing ?? amapSearch(address) }]
		: [
				{ label: 'Google Maps', href: gmaps(address) },
				{ label: 'Apple Maps', href: appleMaps(address) },
			];
}

/** The script an address is written in where it is, and the language tag that picks its font (a Japanese 直 is not a Chinese one). */
const LOCAL_SCRIPT: Readonly<Record<string, { lang: string; script: RegExp }>> = {
	china: { lang: 'zh-Hans', script: /\p{Script=Han}/gu },
	'hong-kong': { lang: 'zh-Hant', script: /\p{Script=Han}/gu },
	japan: { lang: 'ja', script: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu },
	korea: { lang: 'ko', script: /\p{Script=Hangul}/gu },
	thailand: { lang: 'th', script: /\p{Script=Thai}/gu },
};
const count = (s: string, re: RegExp): number => s.match(re)?.length ?? 0;

export interface LegAddress {
	/** What a driver there can read; '' when nobody wrote it down. */
	local: string;
	/** Language tag of `local`. */
	lang: string;
	/** The address in Latin letters; '' when there is only the local one. */
	latin: string;
	/** The place's name in the local script; '' when it has none. */
	localName: string;
	/** The Amap link of the card. */
	amap: string | undefined;
}

/**
 * The address of a leg: the local-script one of the card it names, else its own when that is written in the local
 * script (an English address with a Chinese landmark in brackets is not). null when no address is known.
 */
export function legAddress(
	leg: { address?: string; country?: string },
	card?: {
		name_local: string | null;
		address_local?: string;
		address?: string;
		amap?: string;
	} | null,
): LegAddress | null {
	const own = (leg.address ?? '').trim();
	const there = LOCAL_SCRIPT[leg.country ?? ''];
	const has = (s: string): boolean => there !== undefined && count(s, there.script) > 0;
	const ownIsLocal = there !== undefined && count(own, there.script) > count(own, /[A-Za-z]/g);
	const onCard = card?.address_local ?? '';
	const local = has(onCard) ? onCard : ownIsLocal ? own : '';
	const latin = own !== '' && !ownIsLocal ? own : (card?.address ?? '');
	if (local === '' && latin === '') return null;
	const name = card?.name_local ?? '';
	return {
		local,
		lang: there?.lang ?? '',
		latin: latin === local ? '' : latin,
		localName: has(name) ? name : '',
		amap: card?.amap,
	};
}

export const uberTo = (d: string, o?: string): string =>
	`https://m.uber.com/ul/?action=setPickup&${o !== undefined && o !== '' ? `pickup%5Bformatted_address%5D=${enc(o)}` : 'pickup=my_location'}&dropoff%5Bformatted_address%5D=${enc(d)}`;
export const gdirections = (o: string, d: string): string =>
	`https://www.google.com/maps/dir/?api=1&origin=${enc(o)}&destination=${enc(d)}&travelmode=driving`;

/** "Brazil" for the home country, else the config name (or the id). */
export function countryName(
	id: string | null | undefined,
	countries: readonly { id: string; name: string }[],
): string {
	if (id === undefined || id === null || id === '') return '';
	if (id === 'brazil') return 'Brazil';
	return countries.find((c) => c.id === id)?.name ?? id;
}

/** The country flag emoji from the config ('' for Brazil and unknown ids, as the old site). */
export function countryFlag(
	id: string | null | undefined,
	countries: readonly { id: string; flag: string }[],
): string {
	return countries.find((c) => c.id === id)?.flag ?? '';
}

/** The sign written before an amount in each currency the trip uses (else the code and a space). */
const MONEY_SIGN: Readonly<Record<string, string>> = {
	BRL: 'R$ ',
	USD: 'US$ ',
	CNY: '¥',
	JPY: '¥',
	KRW: '₩',
	THB: '฿',
	HKD: 'HK$ ',
	SGD: 'S$ ',
};

/** "¥740", "R$ 618", "₩45.000" (pt-BR grouping as on Money, at most two decimals). */
export function fmtMoney(n: number, currency: string): string {
	const sign = MONEY_SIGN[currency] ?? `${currency} `;
	return `${sign}${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
}

/** What a booked leg cost: the local amount ('' when it was paid in R$) and the R$ ("about R$ … (rate of 22 Dec)" when
 * converted). */
export function bookingPrice(l: Leg): { local: string; brl: string } | null {
	const cost = bookingCost(l);
	if (cost === null) return null;
	const reais = fmtMoney(Math.round(cost.brl), 'BRL');
	const brl = cost.estimate ? `about ${reais} (rate of ${fmtShort(RATES_DATE)})` : reais;
	return { local: cost.currency === 'BRL' ? '' : fmtMoney(cost.amount, cost.currency), brl };
}

/** A booked leg's quiet line: "¥740 · R$ 618 · booked 30 Nov · on Trip.com" ('' when nothing is recorded). */
export function bookingLine(l: Leg): string {
	if (l.status !== 'booked') return '';
	const price = bookingPrice(l);
	const { on, via } = bookingFacts(l);
	return [
		price?.local ?? '',
		price?.brl ?? '',
		on !== '' ? `booked ${fmtShort(on)}` : '',
		via !== '' ? `on ${via}` : '',
	]
		.filter((x) => x !== '')
		.join(' · ');
}
