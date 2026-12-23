import { expect, test } from 'vitest';
import { commitReport, deployedCommit } from './commit';

const SHA = 'cc073f0bb4867f5b9e51f2593eef562eb5b502d5';
const OTHER = '0123456789abcdef0123456789abcdef01234567';

test('the first full commit sha wins', () => {
	expect(deployedCommit(SHA, OTHER)).toBe(SHA);
	expect(deployedCommit(undefined, OTHER)).toBe(OTHER);
	expect(deployedCommit('', OTHER)).toBe(OTHER);
});

test('anything else is unknown, a source hash above all', () => {
	for (const v of [
		undefined,
		'',
		'unknown',
		'HEAD',
		'$SOURCE_COMMIT',
		'src-0123456789abcdef',
		SHA.slice(0, 16),
	])
		expect(deployedCommit(v)).toBeNull();
});

test('an unknown commit is said to be unknown', () => {
	expect(commitReport(SHA)).toEqual({ sha: SHA });
	expect(commitReport(null)).toEqual({
		sha: null,
		shaError: expect.stringContaining('unknown commit') as string,
	});
});
