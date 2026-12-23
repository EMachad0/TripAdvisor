// What the content knows about a city of the itinerary: its area card, its name and where it is. A stay names a city
// id, which need not have an area card; its position then comes from its places, its stations and airports, or the
// stay itself. Pure.
import { citySlug, stayName } from '@atr/shared/trip';
import type { ContentArea, ContentPayload } from '#lib/content/types.js';
import type { TripLeg } from '#lib/features/trip/types.js';
import type { LatLng } from '#lib/features/citymap/model.js';

type Content = Pick<ContentPayload, 'areas' | 'places' | 'hubs'>;

/** The area card of a city: its own, else one that covers it. */
export const areaOf = (
	areas: readonly ContentArea[],
	country: string,
	city: string,
): ContentArea | null =>
	areas.find((a) => a.country === country && a.id === city) ??
	areas.find((a) => a.country === country && a.cities.includes(city)) ??
	null;

/** The middle of some points: the median of each coordinate, so one far-off day trip does not move it. */
function middle(points: readonly LatLng[]): LatLng | null {
	const mid = (xs: number[]): number | undefined =>
		xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
	const lat = mid(points.map((p) => p.lat));
	const lng = mid(points.map((p) => p.lng));
	return lat === undefined || lng === undefined ? null : { lat, lng };
}

/** Where a city is: its area card, a stop of the config, its places, its hubs, then the stays there. */
export function locateCity(
	content: Content,
	country: string,
	city: string,
	more: {
		stops?: readonly { area: string; lat: number | null; lng: number | null }[];
		stays?: readonly TripLeg[];
	} = {},
): LatLng | null {
	const at = (o: { lat?: number | null; lng?: number | null } | null | undefined): LatLng | null =>
		typeof o?.lat === 'number' && typeof o.lng === 'number' ? { lat: o.lat, lng: o.lng } : null;
	const inCity = (x: { country: string; city: string }): boolean =>
		x.country === country && x.city === city;
	return (
		at(areaOf(content.areas, country, city)) ??
		at(more.stops?.find((s) => s.area === city)) ??
		middle(content.places.flatMap((p) => (inCity(p) && p.loc !== null ? [p.loc] : []))) ??
		middle(content.hubs.filter(inCity)) ??
		at(more.stays?.find((l) => at(l) !== null))
	);
}

const titleCase = (s: string): string =>
	s
		.split('-')
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(' ');

/** A city's name: as a stay writes it ("Xi'an"), else its own area card, else its id in title case. */
export function nameCity(
	content: Pick<Content, 'areas'>,
	country: string,
	city: string,
	stays: readonly TripLeg[] = [],
): string {
	const said = stays.map((l) => stayName(l)).find((x) => citySlug(x) === city);
	const own = content.areas.find((a) => a.country === country && a.id === city);
	return said ?? own?.name ?? titleCase(city);
}

/** "Kyoto", "Kyoto & Osaka" for a stay that covers two towns. */
export const nameStop = (
	content: Pick<Content, 'areas'>,
	stop: { country: string; cities: readonly string[]; stays: readonly TripLeg[] },
): string => stop.cities.map((c) => nameCity(content, stop.country, c, stop.stays)).join(' & ');
