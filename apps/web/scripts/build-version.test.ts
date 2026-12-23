import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { BUILD_INPUTS, buildVersion } from './build-version';

const REPO = path.resolve(import.meta.dirname, '../../..');
const INPUTS = ['app/src', 'app/package.json'];

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const FILES: [string, string][] = [
	['app/src/a.ts', 'a'],
	['app/src/lib/b.ts', 'b'],
	['app/package.json', '{}'],
];

/** A tree in a fresh directory, its files written in the given order. */
function tree(files: [string, string][] = FILES): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atr-build-version-'));
	dirs.push(root);
	for (const [name, text] of files) write(root, name, text);
	return root;
}

function write(root: string, name: string, text: string): void {
	fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
	fs.writeFileSync(path.join(root, name), text);
}

describe('buildVersion', () => {
	test('is the same for the same files: other directory, other order, other times', () => {
		const a = tree();
		const b = tree([...FILES].reverse());
		for (const [name] of FILES) fs.utimesSync(path.join(b, name), 1000, 1000);
		expect(buildVersion(b, INPUTS)).toBe(buildVersion(a, INPUTS));
	});

	test('never looks like a commit', () => {
		expect(buildVersion(tree(), INPUTS)).toMatch(/^src-[0-9a-f]{16}$/);
	});

	test('changes with an edit, a new file, a rename and content moved between files', () => {
		const versions = [
			FILES,
			[['app/src/a.ts', 'A'], ...FILES.slice(1)],
			[...FILES, ['app/src/c.ts', '']],
			[['app/src/z.ts', 'a'], ...FILES.slice(1)],
			[['app/src/a.ts', 'b'], ['app/src/lib/b.ts', 'a'], ...FILES.slice(2)],
		].map((files) => buildVersion(tree(files as [string, string][]), INPUTS));
		expect(new Set(versions).size).toBe(versions.length);
	});

	test('leaves out tests, local env files and everything outside the inputs', () => {
		const root = tree();
		const before = buildVersion(root, INPUTS);
		for (const name of [
			'app/src/a.test.ts',
			'app/src/lib/c.svelte.test.ts',
			'app/src/lib/test.setup.ts',
			'app/src/.DS_Store',
			'app/src/.env.local',
			'app/e2e/a.spec.ts',
			'places/china/x/place.yaml',
		])
			write(root, name, 'x');
		expect(buildVersion(root, INPUTS)).toBe(before);
	});

	test('fails when an input is missing', () => {
		expect(() => buildVersion(tree(), [...INPUTS, 'app/gone'])).toThrow(/ENOENT/);
	});

	test('the real inputs exist, and none is content', () => {
		expect(buildVersion(REPO)).toMatch(/^src-[0-9a-f]{16}$/);
		for (const input of BUILD_INPUTS) expect(input).not.toMatch(/^(places|areas|answers|config)\b/);
	});
});
