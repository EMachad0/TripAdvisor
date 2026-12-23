// The content model cut into sections, so a change costs the section it is in and not the whole model (1.3 MB). Each
// section is served from a URL that holds its hash (GET /api/content lists them), so a saved one is good for ever.
// Pure; shared by the server, the page and the service worker.
import type { ContentPayload } from './types.ts';

/** `rest` is everything small: countries, categories, interests, the route base, hubs. */
export const SECTIONS = ['places', 'areas', 'answers', 'rest'] as const;
export type SectionName = (typeof SECTIONS)[number];

export interface SectionData {
	places: ContentPayload['places'];
	areas: ContentPayload['areas'];
	answers: ContentPayload['answers'];
	rest: Omit<ContentPayload, 'version' | 'places' | 'areas' | 'answers'>;
}

/** GET /api/content. */
export interface ContentManifest {
	/** ContentPayload.version. Not part of any section: a deploy that changes no card changes no section. */
	version: string;
	/** The hash of each section. */
	sections: Record<SectionName, string>;
}

export const isSection = (name: string): name is SectionName =>
	(SECTIONS as readonly string[]).includes(name);

export const sectionUrl = (name: SectionName, hash: string): string =>
	`/api/content/${name}/${hash}`;

export function splitContent(payload: ContentPayload): SectionData {
	const { places, areas, answers, fixtures, countries, categories, interests } = payload;
	const { dominantShare, routeBase, hubs } = payload;
	const rest = { fixtures, countries, categories, interests, dominantShare, routeBase, hubs };
	return { places, areas, answers, rest };
}

export function joinContent(version: string, data: SectionData): ContentPayload {
	return { ...data.rest, version, places: data.places, areas: data.areas, answers: data.answers };
}

/** Whether an answer from the network really is a manifest (a captive portal answers 200 with anything). */
export function isManifest(value: unknown): value is ContentManifest {
	if (typeof value !== 'object' || value === null) return false;
	const { version, sections } = value as Partial<ContentManifest>;
	return (
		typeof version === 'string' &&
		typeof sections === 'object' &&
		SECTIONS.every((s) => typeof (sections as Partial<ContentManifest['sections']>)[s] === 'string')
	);
}
