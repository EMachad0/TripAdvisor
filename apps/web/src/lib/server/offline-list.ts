// GET /api/offline, made once per content version: every page is rendered to learn its tag, which costs about as much as
// opening each card once. It runs a page at a time so that requests get their turn in between, a few seconds after the
// start (hooks.server.ts), and again when the content changes.
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as breathe } from 'node:timers/promises';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { version } from '$app/env';
import { areaPageHtml, placePageHtml, type PageDeps } from '../../routes/place/pages.server.js';
import { assetsDir } from './assets.js';
import { getContent } from './content.js';
import type { Encoding } from './content-sections.js';
import { EMBED_FILES } from './embed-files.js';
import { contentFiles, embeddedMapOf, type ContentFiles } from './maps.js';
import { filesUnder, offlineManifest } from './offline.js';
import { tagOf } from './tag.js';

const enc = encodeURIComponent;

/** The tag of every place and area page, by address: a hash of its HTML as the server sends it. */
export async function pageTags(
	files: ContentFiles,
	// Looks maps up without drawing them: tagging the pages must not ask the tile server for every map.
	map: PageDeps['map'] = (kind, id) => embeddedMapOf(files, kind, id, { render: false }),
): Promise<Map<string, string>> {
	const deps: PageDeps = { files, map };
	const out = new Map<string, string>();
	const add = (url: string, html: string | null): Promise<void> => {
		if (html !== null) out.set(url, tagOf(html));
		return breathe();
	};
	for (const { id } of files.places)
		await add(`/place/${enc(id)}`, await placePageHtml(id, false, deps));
	for (const { id } of files.areas)
		await add(`/area/${enc(id)}`, await areaPageHtml(id, false, deps));
	return out;
}

/** The pages' stylesheets, fonts and script, by address. */
function styles(): Map<string, string | Uint8Array> {
	const dir = assetsDir();
	const out = new Map<string, string | Uint8Array>();
	for (const f of filesUnder(dir))
		out.set(`/assets/${f.split('/').map(enc).join('/')}`, fs.readFileSync(path.join(dir, f)));
	for (const [name, { body }] of Object.entries(EMBED_FILES)) out.set(`/embed/${name}`, body);
	return out;
}

export interface OfflineList {
	/** Changes when anything on the list does. The app's build is not part of it: no saved file depends on it. */
	etag: string;
	body: (encoding: Encoding) => Promise<Buffer>;
}

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

async function make(): Promise<OfflineList> {
	const { payload } = getContent();
	const files = contentFiles();
	const manifest = offlineManifest(files, payload, version, {
		styles: styles(),
		pageTags: await pageTags(files),
	});
	const json = Buffer.from(JSON.stringify(manifest));
	const encoded: Record<Encoding, () => Promise<Buffer>> = {
		br: () => brotli(json, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }),
		gzip: () => gzip(json),
		identity: () => Promise.resolve(json),
	};
	const kept = new Map<Encoding, Promise<Buffer>>();
	return {
		// Weak: the body also names the app's build.
		etag: `W/"${tagOf(JSON.stringify({ ...manifest, version: '' }))}"`,
		body: (encoding) => {
			const body = kept.get(encoding) ?? encoded[encoding]();
			kept.set(encoding, body);
			return body;
		},
	};
}

let current: { content: string; list: Promise<OfflineList> } | null = null;

/** The list for the content of now. */
export function offlineList(): Promise<OfflineList> {
	const content = getContent().version;
	if (current?.content !== content) {
		const made = { content, list: make() };
		current = made;
		made.list.catch(() => {
			// Tried again by the next request.
			if (current === made) current = null;
		});
	}
	return current.list;
}
