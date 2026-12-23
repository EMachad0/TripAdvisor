// Plain data about calls (no Svelte, no Convex): the verdict vocabulary, verdict maps and the undo stack.
export type Verdict = 'must' | 'maybe' | 'skip';
export type Round = 'place' | 'area';

/** Button order everywhere: Skip, Maybe, Must. */
export const VERDICT_ORDER: readonly Verdict[] = ['skip', 'maybe', 'must'];

export const VERDICT_LABEL: Readonly<Record<Verdict, string>> = {
	must: 'Must',
	maybe: 'Maybe',
	skip: 'Skip',
};

export const isVerdict = (x: unknown): x is Verdict =>
	x === 'must' || x === 'maybe' || x === 'skip';

/** Verdicts per round and id (feedback.state verdicts). */
export interface VerdictMap {
	area: Readonly<Record<string, Verdict | undefined>>;
	place: Readonly<Record<string, Verdict | undefined>>;
}

/** One deck swipe that Undo can take back. */
export interface UndoEntry {
	round: Round;
	id: string;
	/** The call before the swipe, which Undo writes back; undefined: the card had none. */
	prev: Verdict | undefined;
}

/** The local key of a card ("place:<id>", "area:<id>"). */
export const cardKey = (round: Round, id: string): string => `${round}:${id}`;

/** The verdict maps with one call changed; `undefined` leaves the card with no call. */
export function withCall<M extends VerdictMap>(
	verdicts: M,
	round: Round,
	id: string,
	verdict: Verdict | undefined,
): M {
	const others = Object.entries(verdicts[round]).filter(([key]) => key !== id);
	return {
		...verdicts,
		[round]: Object.fromEntries(verdict === undefined ? others : [...others, [id, verdict]]),
	};
}

/** Index of the newest undo entry of a round, -1 when none. */
export const lastUndoIndex = (stack: readonly UndoEntry[], round: Round): number =>
	stack.map((u) => u.round).lastIndexOf(round);
