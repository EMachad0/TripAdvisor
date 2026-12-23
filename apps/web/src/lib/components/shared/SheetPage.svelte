<!--
	The full page of a place or area inside the sheet: the platform's page in an iframe, and over it, until that page
	has its text on screen, what the app already knows about the card (SheetFacts) with a line on how the page is doing.
	- Loading; after a few seconds, slow; failed (no network, a server error: never the browser's error page). Slow and
	  failed offer "Try again", and a page that failed is tried again by itself when the network comes back.
	- A page already on the phone is there within FACTS_AFTER_MS: then the facts never show, so the two layouts do not
	  flash through each other. A page that arrives later takes over with a short fade; nothing moves.
	- The page says {atr:'ready'} when its text is there; its document is looked at too, in case its script never
	  arrives. The theme toggle reaches it ({atr:'theme'}).
	The parent makes a new one for every card.
-->
<script lang="ts">
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { SheetTarget } from './PlaceSheet.types.ts';
	import { onReconnect } from './reconnect.ts';
	import { frameState } from './sheet-page.ts';
	import SheetFacts from './SheetFacts.svelte';
	import { SLOW_MS } from './slow.ts';

	interface Props {
		target: SheetTarget;
		src: string;
		title: string;
	}

	let { target, src, title }: Props = $props();

	const POLL_MS = 500;
	const FACTS_AFTER_MS = 250;

	let frame: HTMLIFrameElement | undefined = $state();
	let attempt = $state(0);
	let status = $state<'loading' | 'slow' | 'ready' | 'failed'>('loading');
	let offline = $state(false);
	const waiting = $derived(status === 'loading' || status === 'slow');
	let late = $state(false);
	const facts = $derived(late || status === 'slow' || status === 'failed');

	function look(loaded: boolean): void {
		if (frame === undefined) return;
		const now = frameState(frame, loaded);
		if (now === 'waiting') return;
		offline = !navigator.onLine;
		status = now;
	}

	function retry(): void {
		status = 'loading';
		attempt++;
	}

	$effect(() => {
		const timer = setTimeout(() => {
			late = true;
		}, FACTS_AFTER_MS);
		return () => {
			clearTimeout(timer);
		};
	});

	$effect(() => {
		if (status !== 'loading') return;
		const timer = setTimeout(() => {
			status = 'slow';
		}, SLOW_MS);
		return () => {
			clearTimeout(timer);
		};
	});

	$effect(() => {
		if (!waiting) return;
		const timer = setInterval(() => {
			look(false);
		}, POLL_MS);
		return () => {
			clearInterval(timer);
		};
	});

	$effect(() => {
		if (status !== 'slow' && status !== 'failed') return;
		const now = status;
		return onReconnect((why) => {
			// A slow page may still be on its way: only a real reconnect means its request is lost.
			if (now === 'failed' || why === 'online') retry();
		});
	});

	$effect(() => {
		const onMessage = (e: MessageEvent<unknown>): void => {
			if (e.origin !== location.origin || e.source !== frame?.contentWindow) return;
			const data = e.data;
			if (typeof data !== 'object' || data === null || !('atr' in data)) return;
			if (data.atr === 'ready' && 'path' in data && data.path === src.split('#')[0])
				status = 'ready';
		};
		const observer = new MutationObserver(() => {
			const theme = document.documentElement.getAttribute('data-theme');
			frame?.contentWindow?.postMessage({ atr: 'theme', theme }, location.origin);
		});
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme'],
		});
		window.addEventListener('message', onMessage);
		return () => {
			observer.disconnect();
			window.removeEventListener('message', onMessage);
		};
	});
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
	{#if status !== 'failed'}
		{#key attempt}
			<iframe
				bind:this={frame}
				{src}
				{title}
				class="w-full flex-1 border-0 bg-background"
				aria-busy={waiting}
				inert={waiting}
				onload={() => {
					look(true);
				}}
			></iframe>
		{/key}
	{/if}
	{#if status !== 'ready'}
		<div
			class="absolute inset-0 bg-background"
			data-sheet-loading
			out:fade={{ duration: facts && !prefersReducedMotion.current ? 200 : 0 }}
		>
			{#if facts}
				<SheetFacts {target} loading={status === 'loading'} />
				<div
					class="pointer-events-none absolute inset-x-3 bottom-safe z-10 flex justify-center md:inset-x-4"
				>
					<div
						class="pointer-events-auto flex min-h-12 max-w-full items-center gap-3 rounded-2xl border border-border bg-card py-2 pr-2 pl-4 text-sm shadow-big"
					>
						<p
							class="flex min-w-0 items-center gap-2.5 pr-2"
							role="status"
							aria-label={status === 'loading' ? 'Loading the page' : undefined}
						>
							{#if status === 'loading'}
								<Spinner role="presentation" aria-label="" aria-hidden="true" />
								<span>Loading the full page…</span>
							{:else}
								<CloudOff class="size-4 shrink-0 text-warn" aria-hidden="true" />
								<span>
									{#if status === 'slow'}
										The connection is slow. The full page is still loading.
									{:else if offline}
										You are offline, and the full page is not saved here.
									{:else}
										The full page did not load.
									{/if}
								</span>
							{/if}
						</p>
						{#if status !== 'loading'}
							<Button class="h-11 xl:h-9" onclick={retry}
								><RotateCw data-icon="inline-start" />Try again</Button
							>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
