// Where a leg lives on the site: its card on the Itinerary (`#leg-<id>`; ItineraryView scrolls to it).
import { resolve } from '$app/paths';

export const LEG_HASH = 'leg-';

/** The Itinerary, opened at one leg. */
export const legHref = (id: string): string =>
	`${resolve('/(app)/trip/itinerary')}#${LEG_HASH}${encodeURIComponent(id)}`;

/** The leg id a location hash names ("#leg-cn-beijing"), or null. */
export function legFromHash(hash: string): string | null {
	const h = hash.startsWith('#') ? hash.slice(1) : hash;
	if (!h.startsWith(LEG_HASH)) return null;
	try {
		const id = decodeURIComponent(h.slice(LEG_HASH.length));
		return id === '' ? null : id;
	} catch {
		return null;
	}
}
