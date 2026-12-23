// What was typed in a form that closed without Save (Back, Escape, a tap outside). It waits here, in this tab's
// memory, until the same form opens again; Save, Cancel and "Start over" drop it.
import { toast } from 'svelte-sonner';

const TOAST = 'draft-kept';
/** The form is open again and says it itself: the toast would only cover its buttons. */
export const hideDraftToast = (): void => void toast.dismiss(TOAST);

type Values = Record<string, string>;
const drafts = new Map<string, Values>();

/**
 * A number input holds a number, or null while it is empty, whatever the form's types say.
 */
const text = (v: string | number | null | undefined): string =>
	v === null || v === undefined ? '' : String(v);

/** The fields that differ from what the form opened with. */
export function changedValues(values: Values, opened: Values): Values {
	return Object.fromEntries(
		Object.entries(values)
			.map(([key, v]) => [key, text(v)] as const)
			.filter(([key, v]) => v !== text(opened[key])),
	);
}

/** The form's key: what it edits, and the values a new document starts with. */
export const draftKey = (target: {
	col: string;
	id: string | null;
	preset?: Readonly<Record<string, string>>;
}): string => JSON.stringify([target.col, target.id, target.preset ?? null]);

export const draftOf = (key: string): Values => drafts.get(key) ?? {};

export const dropDraft = (key: string): void => void drafts.delete(key);

/** The form closes without saving: keep what was typed, and say so. Nothing typed: nothing to keep. */
export function keepDraft(key: string, values: Values, opened: Values): void {
	const changed = changedValues(values, opened);
	if (Object.keys(changed).length === 0) {
		drafts.delete(key);
		return;
	}
	drafts.set(key, changed);
	toast('Not saved. What you typed is kept: open the form again to finish it.', { id: TOAST });
}
