// Whether the content on screen is saved on the device: the offline copy counts as up to date only then.
import 'fake-indexeddb/auto';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { readContent } from '#lib/server/content.js';
import { sectionsOf } from '#lib/server/content-sections.js';
import { isSection } from './sections';
import { ContentStore } from './store.svelte';

vi.mock('$app/env', () => ({ browser: true, version: 'test' }));

const { payload } = readContent({
	root: path.resolve(import.meta.dirname, '../../../../../packages/migrate/fixtures/e2e/content'),
	includeFixtures: true,
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

test('content the disk refuses is shown but not on the device, until the disk takes it', async () => {
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.stubGlobal('fetch', async (url: string) => {
		const sections = sectionsOf(payload);
		if (url === '/api/content') return Response.json(sections.manifest);
		const [, , , name = '', hash = ''] = url.split('/');
		const bytes = isSection(name) ? await sections.bytes(name, hash, 'identity') : null;
		return new Response(bytes === null ? null : new Uint8Array(bytes));
	});
	const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
		throw new DOMException('no room', 'QuotaExceededError');
	});
	const store = new ContentStore();
	store.start();
	await store.settled;
	expect(store.payload).toEqual(payload);
	expect(store.onDevice).toBe(false);

	full.mockRestore();
	await store.refresh();
	await store.refresh();
	expect(store.onDevice).toBe(true);

	// The next start finds it there.
	vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
	const next = new ContentStore();
	next.start();
	await next.settled;
	expect(next.payload).toEqual(payload);
	expect(next.onDevice).toBe(true);
});
