// Bringing the saved content up to date: ask which content is current, fetch the sections this device does not have,
// then switch to them at once (saved.ts). Used by the page (store.svelte.ts) and by the service worker, which fills
// an empty store before it takes over from a build that kept its content inside the pages.
import { fetchWhole, Final, retrying } from '../net/patient.ts';
import {
	isManifest,
	SECTIONS,
	sectionUrl,
	type ContentManifest,
	type SectionName,
} from './sections.ts';
import type { SavedContent } from './saved.ts';

export type UpdateResult =
	/** The device already had the current content. */
	| 'same'
	/** New content is saved. */
	| 'updated'
	/** The server says nobody is signed in here. */
	| 'signed-out'
	/** The network or the server did not deliver it. What arrived is kept for the next try. */
	| 'failed';

export interface UpdateOptions {
	tries?: number;
	baseMs?: number;
	idleMs?: number;
}

class SignedOut extends Final {}
/** The content changed between the manifest and a section: start again from the manifest. */
class Moved extends Error {}

async function getJson(url: string, idleMs: number | undefined): Promise<unknown> {
	const { res, body } = await fetchWhole(url, { credentials: 'same-origin' }, idleMs);
	if (res.status === 401) throw new SignedOut('signed out');
	if (res.status === 404) throw new Moved(url);
	if (!res.ok || res.redirected) throw new Error(`${url} answered ${String(res.status)}`);
	return JSON.parse(new TextDecoder().decode(body));
}

export async function updateContent(
	saved: SavedContent,
	{ tries = 3, baseMs = 1000, idleMs }: UpdateOptions = {},
): Promise<UpdateResult> {
	const again = { tries, baseMs };
	const section = async (name: SectionName, manifest: ContentManifest): Promise<void> => {
		const hash = manifest.sections[name];
		if (await saved.has(name, hash)) return;
		await saved.put(name, hash, await getJson(sectionUrl(name, hash), idleMs));
	};
	try {
		return await retrying(async () => {
			const manifest = await getJson('/api/content', idleMs);
			if (!isManifest(manifest)) throw new Error('/api/content did not answer with a manifest');
			const before = await saved.manifest();
			if (
				before?.version === manifest.version &&
				SECTIONS.every((s) => before.sections[s] === manifest.sections[s])
			)
				return 'same';
			// Each section is saved on arrival, so the next try asks only for the ones still missing.
			const settled = await Promise.allSettled(SECTIONS.map((s) => section(s, manifest)));
			for (const r of settled) if (r.status === 'rejected') throw r.reason;
			await saved.commit(manifest);
			return 'updated';
		}, again);
	} catch (error) {
		if (error instanceof SignedOut) return 'signed-out';
		console.warn('content: not updated', error);
		return 'failed';
	}
}
