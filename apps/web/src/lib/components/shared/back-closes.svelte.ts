// Back closes what is open over the page (a sheet, a form) instead of leaving the page.
//
// `backCloses(isOpen, close)`, called while a component is set up, keeps one history entry (a shallow one, on the same
// URL) for as long as something is open. Back takes the entry away and closes the newest open thing. Closing it any
// other way takes the entry back out, so the next Back does what the page expects.
//
// The entry is shared by everything open, not one per sheet: when one sheet replaces another in the same update (a
// plan, then its edit form), the entry stays as it is.
import { tick, untrack } from 'svelte';
import { goto, onNavigate } from '$app/navigation';
import { page } from '$app/state';

/** What is open, oldest first. */
const open: { close: () => void }[] = [];
/** Where the history entry is: not there, on its way in, or the current entry. */
let entry: 'none' | 'pushing' | 'in' = 'none';

/** Bring the history entry in line with what is open. */
async function sync(): Promise<void> {
	if (open.length > 0 && entry === 'none') {
		entry = 'pushing';
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- an entry on the current URL: only the history state changes
		await goto(page.url.href, { state: { atrSheet: true }, shallow: true });
		entry = 'in';
		// Closed before the entry landed.
		if (open.length === 0) await sync();
	} else if (open.length === 0 && entry === 'in') {
		entry = 'none';
		history.back();
	}
}

function onpopstate(): void {
	if (entry !== 'in') return;
	entry = 'none';
	open.at(-1)?.close();
	// Something else is still open under it: it gets an entry of its own.
	void tick().then(sync);
}

/** Call during component setup. `isOpen` is read reactively; `close` runs when Back is pressed while it is open. */
export function backCloses(isOpen: () => boolean, close: () => void): void {
	$effect(() => {
		if (!isOpen()) return;
		return untrack(() => {
			const item = { close };
			if (open.length === 0) window.addEventListener('popstate', onpopstate);
			open.push(item);
			void tick().then(sync);
			return () => {
				open.splice(open.indexOf(item), 1);
				if (open.length === 0) window.removeEventListener('popstate', onpopstate);
				void tick().then(sync);
			};
		});
	});
	// Leaving for another page from inside the sheet: the entry is no longer the current one, so leave it alone.
	onNavigate((navigation) => {
		if (navigation.from?.url.pathname !== navigation.to?.url.pathname) entry = 'none';
	});
}
