import { describe, expect, it } from 'vitest';
import { isVerdict, lastUndoIndex, withCall, type UndoEntry } from './model.ts';

describe('calls and undo', () => {
	const verdicts = {
		area: { harbin: 'must' as const },
		place: { harbin: 'skip' as const, shibuya: 'maybe' as const },
	};

	it('changes or clears only the card of the right round', () => {
		const cleared = withCall(verdicts, 'area', 'harbin', undefined);
		expect(cleared).toEqual({ area: {}, place: { harbin: 'skip', shibuya: 'maybe' } });
		expect(withCall(cleared, 'area', 'harbin', 'maybe').area).toEqual({ harbin: 'maybe' });
		expect(verdicts.area).toEqual({ harbin: 'must' });
	});
	it('finds the newest entry of a round', () => {
		const stack: UndoEntry[] = [
			{ round: 'place', id: 'a', prev: undefined },
			{ round: 'area', id: 'b', prev: undefined },
			{ round: 'place', id: 'c', prev: 'skip' },
		];
		expect(lastUndoIndex(stack, 'place')).toBe(2);
		expect(lastUndoIndex(stack, 'area')).toBe(1);
		expect(lastUndoIndex([], 'area')).toBe(-1);
	});
	it('knows the three verdicts', () => {
		expect(['must', 'maybe', 'skip', 'nope', null].map(isVerdict)).toEqual([
			true,
			true,
			true,
			false,
			false,
		]);
	});
});
