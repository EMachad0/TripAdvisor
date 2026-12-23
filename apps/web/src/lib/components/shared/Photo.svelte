<!--
	Every photo in the app (tiles, cards, rows, the sheet, the photo viewer). It fills its parent, which gives the size
	and must be positioned (`relative`).
	- Loading: a quiet pulse the size of the photo, for a few seconds. Then, still nothing: the fallback (the local
	  name, the category icon), and the photo fades in over it if it arrives after all.
	- Failed: the fallback, never the browser's broken-image icon. Tried again when the network comes back
	  (reconnect.ts), or by `retry()`.
	- When the page has already shown this photo in another size (the tile, then the sheet, then the viewer), that one
	  stands in at once, so a tap on a photo never leads to an empty box.
	- Lazy, unless `eager`: pass that for what the first screen shows.
	`fit="contain"` shows the photo whole (the viewer); its parent then draws the placeholder.
-->
<script lang="ts" module>
	/** A photo in any of its widths: `/media/<id>/<name>`. */
	const photoOf = (url: string): string =>
		new URL(url, location.origin).pathname.replace(/-\d+\.webp$/, '');

	/** The rendition of each photo last shown on this page. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once per photo: a later size must not swap the stand-in
	const shown = new Map<string, string>();
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { browser } from '$app/env';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import { cn } from '#lib/utils.js';
	import type { PhotoStatus } from './Photo.types.ts';
	import { onReconnect } from './reconnect.ts';
	import { watchWait } from './slow.ts';

	interface Props {
		/** null: there is no photo, the fallback shows. */
		src: string | null;
		srcset?: string;
		sizes?: string;
		alt?: string;
		width?: number | undefined;
		height?: number | undefined;
		eager?: boolean;
		fit?: 'cover' | 'contain';
		onstatus?: (status: PhotoStatus) => void;
		fallback?: Snippet;
	}

	let {
		src,
		srcset,
		sizes,
		alt = '',
		width,
		height,
		eager = false,
		fit = 'cover',
		onstatus,
		fallback,
	}: Props = $props();

	/** Starts over for another photo and for every new try. */
	let attempt = $state(0);
	const key = $derived(`${src ?? ''} ${String(attempt)}`);
	let settled = $state<{ key: string; status: PhotoStatus } | null>(null);
	const status: PhotoStatus = $derived(settled?.key === key ? settled.status : 'loading');
	const settle = (now: PhotoStatus): void => {
		settled = { key, status: now };
	};

	/** The size of this photo already shown elsewhere, null when there is none (or it is gone after all). */
	const known = $derived(src === null || !browser ? null : (shown.get(photoOf(src)) ?? null));
	let gone = $state<string | null>(null);
	const standIn = $derived(known === gone ? null : known);
	const missing = $derived(src === null || status === 'slow' || status === 'failed');

	/** On screen at least once: the pulse runs only there. */
	let seen = $state(false);

	export function retry(): void {
		if (status !== 'loaded') attempt++;
	}

	$effect(() => {
		onstatus?.(status);
	});

	$effect(() => {
		if (status !== 'failed' && status !== 'slow') return;
		const now = status;
		return onReconnect((why) => {
			// A slow photo may still be on its way: only a real reconnect means its request is lost.
			if (now === 'failed' || why === 'online') retry();
		});
	});

	function arrived(el: HTMLImageElement): void {
		shown.set(photoOf(el.currentSrc), el.currentSrc);
		settle('loaded');
	}

	/** Events of an <img> that was replaced say nothing about the one on screen. */
	const current = (e: Event): boolean =>
		e.currentTarget instanceof Node && e.currentTarget.isConnected;

	function watch(el: HTMLImageElement): () => void {
		// Settled before the handlers were there (kept in memory, or loaded before hydration).
		if (el.complete && el.currentSrc !== '') {
			if (el.naturalWidth > 0) arrived(el);
			else settle('failed');
		}
		return watchWait(
			el,
			() => {
				seen = true;
			},
			() => {
				if (status === 'loading') settle('slow');
			},
		);
	}
</script>

{#if fallback && missing && standIn === null}
	<span
		class="absolute inset-0 grid place-items-center"
		aria-hidden={status === 'slow' ? 'true' : undefined}
		in:fade={{ duration: src === null || prefersReducedMotion.current ? 0 : 200 }}
		out:fade={{ duration: prefersReducedMotion.current ? 0 : 200 }}>{@render fallback()}</span
	>
{/if}
{#if standIn !== null}
	<img
		src={standIn}
		alt={status === 'failed' ? alt : ''}
		draggable="false"
		class={cn(
			'absolute inset-0 size-full select-none',
			fit === 'cover' ? 'object-cover' : 'object-contain',
		)}
		onerror={() => {
			gone = standIn;
		}}
	/>
{/if}
{#if src !== null && status !== 'failed'}
	{#if status === 'loading' && fit === 'cover' && standIn === null}
		<span
			class={cn('absolute inset-0 bg-muted', seen && 'motion-safe:animate-pulse')}
			aria-hidden="true"
			data-photo-loading
		></span>
	{/if}
	{#key key}
		<img
			{src}
			{srcset}
			{sizes}
			{alt}
			{width}
			{height}
			loading={eager ? 'eager' : 'lazy'}
			decoding="async"
			draggable="false"
			class={cn(
				'absolute inset-0 size-full select-none motion-safe:transition-opacity motion-safe:duration-250 motion-safe:ease-soft',
				fit === 'cover' ? 'object-cover' : 'object-contain',
				status !== 'loaded' && 'opacity-0',
			)}
			onload={(e) => {
				if (current(e) && e.currentTarget instanceof HTMLImageElement) arrived(e.currentTarget);
			}}
			onerror={(e) => {
				if (current(e)) settle('failed');
			}}
			{@attach watch}
		/>
	{/key}
{/if}
