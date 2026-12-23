// The traveler's calls (Must / Maybe / Skip) as every screen sees them, and the one way to change one.
//
// - `setCall(round, id, verdict)`: feedback.swipe through #lib/sync/write.ts with an optimistic update of
//   feedback.state (Convex rolls it back when the write fails), plus the old toasts.
// - `undoStack` / `undoLast`: the deck's undo (the area sheet pushes an entry too, as the old openArea did). Undo is
//   a write like any other: the log is append-only and its latest line wins, so it adds a line with the call the
//   card had before, or `none` when it had no call. It goes through the outbox, so it holds after a reload and works
//   offline.
import { toast } from 'svelte-sonner';
import { api } from '#convex/_generated/api.js';
import type { FeedbackState } from '#convex/feedback.js';
import { write, type WriteOutcome } from '#lib/sync/write.js';
import {
	lastUndoIndex,
	VERDICT_LABEL,
	withCall,
	type Round,
	type UndoEntry,
	type Verdict,
	type VerdictMap,
} from './model.ts';

/** Undo entries, newest last. */
export const undoStack: UndoEntry[] = $state([]);

const NO_CALLS: VerdictMap = { area: {}, place: {} };

/** The verdicts, empty before feedback loads. */
export const verdictsOf = (feedback: Pick<FeedbackState, 'verdicts'> | undefined): VerdictMap =>
	feedback?.verdicts ?? NO_CALLS;

export const canUndo = (round: Round): boolean => lastUndoIndex(undoStack, round) >= 0;

/** Append one line to the log, shown at once. `undefined`: the card has no call again. */
const send = (
	round: Round,
	id: string,
	verdict: Verdict | undefined,
	ms?: number,
): Promise<WriteOutcome<'feedback.swipe'>> =>
	write(
		'feedback.swipe',
		{ round, id, verdict: verdict ?? 'none', ...(ms === undefined ? {} : { ms }) },
		{
			quiet: true,
			optimistic: (store) => {
				const cur = store.getQuery(api.feedback.state, {});
				if (cur === undefined) return;
				store.setQuery(
					api.feedback.state,
					{},
					{ ...cur, verdicts: withCall(cur.verdicts, round, id, verdict) },
				);
			},
		},
	);

/** A refused write that waits in the outbox and is sent later (writes paused, signed out). */
const isKept = (outcome: Refusal): boolean =>
	outcome.reason === 'frozen' || outcome.reason === 'auth';

/**
 * Undo the newest swipe of a round: the card gets back the call it had, or none, at once on screen. Returns the
 * entry, or null when there is nothing to undo. A refused undo puts its entry back, so it can be tried again.
 */
export function undoLast(round: Round): UndoEntry | null {
	const i = lastUndoIndex(undoStack, round);
	const entry = i < 0 ? undefined : undoStack.splice(i, 1)[0];
	if (entry === undefined) return null;
	void send(round, entry.id, entry.prev).then((outcome) => {
		if (outcome.ok) return;
		if (!isKept(outcome)) undoStack.push(entry);
		reportRefusal(outcome, 'Couldn’t undo');
	});
	return entry;
}

type Refusal = Extract<WriteOutcome<'feedback.swipe' | 'feedback.note'>, { ok: false }>;

/** The toast after a refused write (the old "Couldn’t save: <reason>"); guest and frozen keep write.ts's words. */
export function reportRefusal(outcome: Refusal, prefix: string): void {
	if (outcome.reason === 'frozen') toast.warning(outcome.message);
	else if (outcome.reason === 'guest') toast.error(outcome.message);
	else toast.error(`${prefix}: ${outcome.message}`);
}

export interface SetCallOptions {
	/** Time the card was on screen (deck swipes). */
	ms?: number;
	/** Toast "<Verdict>: <name>" once it landed (sheet, My calls). */
	toastName?: string;
	/** Push an undo entry at once (deck swipes, area sheet); it is dropped again if the write fails. */
	undo?: boolean;
}

/**
 * Change a call. Optimistic: feedback.state shows it at once and Convex rolls it back if the write fails.
 * `prev` is the call before (for the undo entry). Resolves true when it landed.
 */
export async function setCall(
	round: Round,
	id: string,
	verdict: Verdict,
	prev: Verdict | undefined,
	options: SetCallOptions = {},
): Promise<boolean> {
	if (options.undo === true) undoStack.push({ round, id, prev });
	const outcome = await send(round, id, verdict, options.ms);
	if (!outcome.ok) {
		if (options.undo === true && !isKept(outcome)) {
			const i = undoStack.findLastIndex((u) => u.round === round && u.id === id);
			if (i >= 0) undoStack.splice(i, 1);
		}
		reportRefusal(outcome, 'Couldn’t save');
		return false;
	}
	if (options.toastName !== undefined) toast(`${VERDICT_LABEL[verdict]}: ${options.toastName}`);
	return true;
}
