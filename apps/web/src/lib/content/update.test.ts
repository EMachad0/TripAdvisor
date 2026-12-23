// The saved content and its updates, over IndexedDB (fake-indexeddb) and a server that can fail at any request.
import 'fake-indexeddb/auto';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readContent } from '#lib/server/content.js';
import { encodingFor, sectionsOf } from '#lib/server/content-sections.js';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { memoryContent, openSavedContent, type SavedContent } from './saved';
import { isManifest, isSection, joinContent, splitContent } from './sections';
import type { ContentPayload } from './types';
import { updateContent } from './update';

const { payload: first } = readContent({
	root: path.resolve(import.meta.dirname, '../../../../../packages/migrate/fixtures/e2e/content'),
	includeFixtures: true,
});
const answer = first.answers[0];
if (answer === undefined) throw new Error('the e2e content has no answers');
/** One more answer card, and nothing else. */
const second: ContentPayload = {
	...first,
	version: 'v2',
	answers: [{ ...answer, id: 'new' }, ...first.answers],
};

let live = first;
let asked: string[] = [];
let answerWith: (url: string) => Response | undefined = () => undefined;
const FAST = { tries: 1, baseMs: 1 };

beforeEach(() => {
	live = first;
	asked = [];
	answerWith = () => undefined;
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.stubGlobal('fetch', async (url: string) => {
		asked.push(url);
		const forced = answerWith(url);
		if (forced !== undefined) return forced;
		const sections = sectionsOf(live);
		if (url === '/api/content') return Response.json(sections.manifest);
		const [, , , name = '', hash = ''] = url.split('/');
		const bytes = isSection(name) ? await sections.bytes(name, hash, 'identity') : null;
		return bytes === null
			? new Response(null, { status: 404 })
			: new Response(new Uint8Array(bytes));
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('sections', () => {
	test('cutting and joining gives the same content', () => {
		expect(joinContent(first.version, splitContent(first))).toEqual(first);
	});
	test('a new answer changes one section, a new version alone none', () => {
		const a = sectionsOf(first).manifest;
		const b = sectionsOf(second).manifest;
		expect(b.sections).toEqual({ ...a.sections, answers: b.sections.answers });
		expect(b.sections.answers).not.toBe(a.sections.answers);
		const redeployed = sectionsOf({ ...first, version: 'v9' }).manifest;
		expect(redeployed).toEqual({ version: 'v9', sections: a.sections });
	});
	test('what goes out compressed is what went in; an old hash gets nothing', async () => {
		const s = sectionsOf(first);
		const { places } = s.manifest.sections;
		const plain = await s.bytes('places', places, 'identity');
		const br = await s.bytes('places', places, 'br');
		const gz = await s.bytes('places', places, 'gzip');
		expect(plain && br && brotliDecompressSync(br).equals(plain)).toBe(true);
		expect(plain && gz && gunzipSync(gz).equals(plain)).toBe(true);
		expect(s.bytes('places', 'old', 'br')).toBeNull();
	});
	test('the encoding a browser accepts', () => {
		expect(encodingFor('gzip, deflate, br, zstd')).toBe('br');
		expect(encodingFor('gzip, br;q=0')).toBe('gzip');
		expect(encodingFor(null)).toBe('identity');
	});
	test('a captive portal page is not a manifest', () => {
		expect(isManifest(sectionsOf(first).manifest)).toBe(true);
		expect(isManifest({ version: 'x' })).toBe(false);
		expect(isManifest('<html>')).toBe(false);
	});
});

for (const [kind, open] of [
	['IndexedDB', openSavedContent],
	['memory', () => Promise.resolve(memoryContent())],
] as const) {
	describe(`updateContent over ${kind}`, () => {
		let saved: SavedContent;
		beforeEach(async () => {
			saved = await open();
			await saved.clear();
		});

		test('fetches everything once, then only what changed', async () => {
			expect(await saved.load()).toBeNull();
			expect(await updateContent(saved, FAST)).toBe('updated');
			expect(await saved.load()).toEqual(first);
			asked = [];
			expect(await updateContent(saved, FAST)).toBe('same');
			expect(asked).toEqual(['/api/content']);
			asked = [];
			live = second;
			expect(await updateContent(saved, FAST)).toBe('updated');
			expect(asked.map((u) => u.split('/')[3])).toEqual([undefined, 'answers']);
			expect(await saved.load()).toEqual(second);
		});

		test('an update that breaks off leaves the old content whole and keeps what arrived', async () => {
			await updateContent(saved, FAST);
			live = { ...second, areas: second.areas.slice(1) };
			answerWith = (url) => (url.includes('/areas/') ? new Response('{"cut') : undefined);
			expect(await updateContent(saved, FAST)).toBe('failed');
			expect(await saved.load()).toEqual(first);
			answerWith = () => undefined;
			asked = [];
			expect(await updateContent(saved, FAST)).toBe('updated');
			expect(asked.map((u) => u.split('/')[3])).toEqual([undefined, 'areas']);
			expect(await saved.load()).toEqual(live);
		});

		test('content that changes during the update: the next try starts from the new manifest', async () => {
			const old = sectionsOf(first).manifest;
			let stale = true;
			live = second;
			answerWith = (url) => {
				if (url !== '/api/content' || !stale) return undefined;
				stale = false;
				return Response.json(old);
			};
			expect(await updateContent(saved, { tries: 2, baseMs: 1 })).toBe('updated');
			expect(await saved.load()).toEqual(second);
		});

		test('signed out only when the server says 401', async () => {
			answerWith = () => new Response(null, { status: 401 });
			expect(await updateContent(saved, { tries: 3, baseMs: 1 })).toBe('signed-out');
			expect(asked).toHaveLength(1);
			for (const status of [403, 500, 503]) {
				answerWith = () => new Response(null, { status });
				expect(await updateContent(saved, FAST), String(status)).toBe('failed');
			}
			vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
			expect(await updateContent(saved, FAST)).toBe('failed');
		});
	});
}
