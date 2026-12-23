// The content the app shows (one store per tab). It starts from what is saved on the device and is brought up to
// date behind the screen; `payload` changes in one step, so no screen ever sees half an update.
import { browser } from '$app/env';
import { isoNow } from './derive.ts';
import { openSavedContent, type DeviceContent } from './saved.ts';
import type { ContentPayload } from './types.ts';
import { updateContent } from './update.ts';

/** With nothing saved and nothing arriving, try again by itself this often. */
const RETRY_MISSING_MS = 10_000;

export interface ContentHooks {
	/** The server said nobody is signed in here. */
	signedOut: () => void;
	/** Resolves when new content may replace what is on screen (nothing is being edited). */
	free: () => Promise<void>;
}

export class ContentStore {
	/** null until there is content to show. */
	payload = $state.raw<ContentPayload | null>(null);
	/** Nothing is saved and it could not be fetched. */
	missing = $state(false);
	/** Whether `payload` is saved on the device. False: only in memory, so the next start needs the network. */
	onDevice = $state(false);
	/** When this content was loaded (ISO): the "now" of cards with no firstSeen row yet. */
	loadedAt = $state('');

	#saved: DeviceContent | null = null;
	/** The server said so before anyone listened (a page's `load` starts the store before the layout is there). */
	#signedOut = false;
	#updating: Promise<void> | null = null;
	#hooks: ContentHooks = { signedOut: () => undefined, free: () => Promise.resolve() };
	#retry: ReturnType<typeof setTimeout> | undefined;
	#settle: () => void = () => undefined;
	/** Resolves once there is content, or once it is clear that there is none for now. */
	readonly settled = new Promise<void>((resolve) => {
		this.#settle = resolve;
	});

	/** Show what is saved, then look for newer. Safe to call more than once. */
	start(): void {
		if (!browser || this.#saved !== null) return;
		this.#saved = openSavedContent();
		void this.#saved.load().then((payload) => {
			if (payload !== null) this.#show(payload);
			return this.refresh();
		});
	}

	connect(hooks: ContentHooks): void {
		this.#hooks = hooks;
		if (this.#signedOut) hooks.signedOut();
	}

	/** Look for newer content. One look at a time; a failure leaves the content on screen as it is. */
	refresh(): Promise<void> {
		if (this.#saved === null || this.#signedOut) return Promise.resolve();
		clearTimeout(this.#retry);
		this.#updating ??= this.#update(this.#saved)
			.catch((error: unknown) => {
				console.warn('content: update failed', error);
			})
			.finally(() => {
				this.#updating = null;
				if (this.payload !== null) return;
				if (!this.#signedOut) {
					this.missing = true;
					this.#retry = setTimeout(() => void this.refresh(), RETRY_MISSING_MS);
				}
				this.#settle();
			});
		return this.#updating;
	}

	async #update(saved: DeviceContent): Promise<void> {
		if ((await updateContent(saved, { tries: 2 })) === 'signed-out') {
			this.#signedOut = true;
			this.#hooks.signedOut();
			return;
		}
		// `same` still loads when another tab saved this content while this one showed an older one.
		const current = await saved.manifest();
		if (current === null) return;
		// The disk did not take it before: it may now.
		if (!saved.onDevice(current.version)) await saved.commit(current);
		if (current.version === this.payload?.version) {
			this.onDevice = saved.onDevice(current.version);
			return;
		}
		const next = await saved.load();
		if (next === null) return;
		if (this.payload !== null) await this.#hooks.free();
		this.#show(next);
	}

	#show(payload: ContentPayload): void {
		this.payload = payload;
		this.onDevice = this.#saved?.onDevice(payload.version) ?? false;
		this.loadedAt = isoNow();
		this.missing = false;
		this.#settle();
	}
}

export const contentStore = new ContentStore();
