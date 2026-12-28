<!--
	The header's cloud: whether the offline copy (download.svelte.ts) is up to date, without getting in the way. A
	quiet icon beside the theme toggle; colour only when something waits. It links to Prep → Offline, which has the
	details. Hidden where the browser cannot keep a copy.
-->
<script lang="ts">
	import CloudCheck from '@lucide/svelte/icons/cloud-check';
	import CloudDownload from '@lucide/svelte/icons/cloud-download';
	import CloudSync from '@lucide/svelte/icons/cloud-sync';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import { offlineCopy as copy } from './download.svelte.ts';

	interface Props {
		/** The content version the app shows now. */
		contentVersion: string;
	}

	let { contentVersion }: Props = $props();

	const status = $derived(copy.status(contentVersion));
	const label = $derived.by(() => {
		switch (status) {
			case 'synced':
				return 'Offline copy up to date';
			case 'saving':
				return `Updating the offline copy, ${String(copy.total > 0 ? Math.round((copy.done / copy.total) * 100) : 0)}%`;
			case 'waiting':
				return 'Offline copy up to date; photos wait for Wi-Fi';
			case 'full':
				return 'Offline copy incomplete: no room on this device';
			case 'unsaved':
				return 'Offline copy incomplete: the trip is not saved on this device';
			case 'stale':
				return 'Offline copy out of date';
			case 'none':
				return 'No offline copy yet';
		}
	});
</script>

<!-- `loaded` is only ever true in the browser, so the server renders nothing here. -->
{#if copy.loaded && copy.supported}
	<Button
		href={resolve('/(app)/prep/offline')}
		variant="ghost"
		size="icon"
		aria-label={label}
		title={label}
		data-testid="offline-indicator"
		data-status={status}
	>
		<span class="relative">
			{#if status === 'synced' || status === 'waiting'}
				<CloudCheck class="text-muted-foreground" aria-hidden="true" />
			{:else if status === 'saving'}
				<CloudSync class="text-muted-foreground" aria-hidden="true" />
			{:else}
				<CloudDownload class="text-muted-foreground" aria-hidden="true" />
			{/if}
			{#if status !== 'synced'}
				<span
					class={cn(
						'absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-background',
						status === 'saving' ? 'bg-cat motion-safe:animate-pulse' : 'bg-maybe',
					)}
					aria-hidden="true"
				></span>
			{/if}
		</span>
	</Button>
{/if}
