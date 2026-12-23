<!--
	Opens the app from the device: the saved content and the last known member, with no network. Until both are there
	the boot frame of the HTML stays on screen; when there is nothing saved and it cannot be fetched, this says so.
-->
<script lang="ts">
	import AppRoot from '#lib/components/shell/AppRoot.svelte';
	import AppUnreachable from '#lib/components/shell/AppUnreachable.svelte';
	import { bootDone } from '#lib/components/shell/boot.js';
	import { refreshFree } from '#lib/components/shell/refresh.svelte.js';
	import { contentStore } from '#lib/content/store.svelte.js';
	import { session } from '#lib/sync/session.svelte.js';
	import { queryMirror } from '#lib/sync/write.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	session.start(queryMirror());
	contentStore.connect({ signedOut: () => void session.end(), free: refreshFree });
	contentStore.start();

	const me = $derived(session.me);
	const content = $derived(contentStore.payload);
	const ready = $derived(me !== null && content !== null);
	const unreachable = $derived(contentStore.missing || session.unreachable);

	$effect(() => {
		if (ready || unreachable) bootDone();
	});

	async function retry(): Promise<void> {
		await Promise.all([
			session.me === null ? session.ask() : undefined,
			contentStore.payload === null ? contentStore.refresh() : undefined,
		]);
	}
</script>

{#if me !== null && content !== null}
	<AppRoot {me} {content} now={contentStore.loadedAt}>
		{@render children()}
	</AppRoot>
{:else if unreachable}
	<AppUnreachable onretry={retry} />
{/if}
