<!--
	An address with the ways to get there (the old placeBlock): the address itself is one button that copies it as is,
	ready to paste into Uber, DiDi, Grab or a map app, then the maps for its country (Amap alone in mainland China,
	else Google Maps and Apple Maps).
-->
<script lang="ts">
	import CopyIcon from '@lucide/svelte/icons/copy';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import { Button } from '#lib/components/ui/button/index.js';
	import { copyText } from '../actions.ts';
	import { addressMaps } from '../format.ts';
	import Label from './Label.svelte';

	interface Props {
		address: string;
		label?: string;
		/** The country id the address is in (a stay's `country`); "china" swaps Google and Apple for Amap. */
		country?: string | undefined;
		/** The Amap link of the card this address belongs to, when there is one. */
		amap?: string | undefined;
	}

	let { address, label = 'Address', country, amap }: Props = $props();
	const maps = $derived(addressMaps(address, country, amap));
</script>

<div class="flex flex-col gap-2.5">
	<button
		type="button"
		class="group flex min-h-11 w-full items-start gap-3 rounded-xl border border-border bg-muted/40 p-2 text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:bg-muted"
		aria-label="Copy address: {address}"
		onclick={() => {
			void copyText(address);
		}}
	>
		<span class="grid size-9 shrink-0 place-items-center rounded-lg bg-ok/12 text-ok">
			<MapPinIcon class="size-4.5" aria-hidden="true" />
		</span>
		<span class="min-w-0 flex-1 text-sm leading-snug wrap-anywhere">
			<Label>{label} · tap to copy</Label>
			{address}
		</span>
		<CopyIcon
			class="mt-0.5 size-4 shrink-0 text-ink-3 group-hover:text-primary"
			aria-hidden="true"
		/>
	</button>
	<div class="flex flex-wrap gap-1.5">
		{#each maps as m (m.label)}
			<Button variant="outline" size="sm" href={m.href} target="_blank" rel="noopener noreferrer"
				>{m.label}</Button
			>
		{/each}
	</div>
</div>
