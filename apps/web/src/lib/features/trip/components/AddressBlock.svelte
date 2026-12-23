<!--
	An address with the ways to get there. The address is one button that copies it as is, ready to paste into DiDi,
	Uber, Grab or a map app: the local script first and large, the English one under it. Then "Show to driver" (only
	when there is a local-script address) and the maps for the country (Amap alone in mainland China, else Google Maps
	and Apple Maps).
-->
<script lang="ts">
	import CarTaxiFrontIcon from '@lucide/svelte/icons/car-taxi-front';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import { Button } from '#lib/components/ui/button/index.js';
	import { copyText } from '../actions.ts';
	import { addressMaps, type LegAddress } from '../format.ts';
	import DriverView from './DriverView.svelte';
	import Label from './Label.svelte';

	interface Props {
		address: LegAddress;
		/** What the place is called on the page. */
		name: string;
		/** The country id the address is in (a stay's `country`); "china" swaps Google and Apple for Amap. */
		country?: string | undefined;
	}

	let { address: a, name, country }: Props = $props();
	const main = $derived(a.local === '' ? a.latin : a.local);
	const maps = $derived(addressMaps(main, country, a.amap));
	let driver = $state(false);
</script>

<div class="flex flex-col gap-2.5">
	<button
		type="button"
		class="group flex min-h-11 w-full items-start gap-3 rounded-xl border border-border bg-muted/40 p-2 text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:bg-muted"
		aria-label="Copy address: {main}"
		onclick={() => {
			void copyText(main);
		}}
	>
		<span class="grid size-9 shrink-0 place-items-center rounded-lg bg-ok/12 text-ok">
			<MapPinIcon class="size-4.5" aria-hidden="true" />
		</span>
		<span class="min-w-0 flex-1 text-sm leading-snug wrap-anywhere">
			<Label>Address · tap to copy</Label>
			{#if a.local !== ''}
				<span lang={a.lang} class="block text-xl leading-snug font-medium">{a.local}</span>
				{#if a.latin !== ''}<span class="mt-1 block text-muted-foreground">{a.latin}</span>{/if}
			{:else}{a.latin}{/if}
		</span>
		<CopyIcon
			class="mt-0.5 size-4 shrink-0 text-ink-3 group-hover:text-primary"
			aria-hidden="true"
		/>
	</button>
	<div class="flex flex-wrap gap-2">
		{#if a.local !== ''}
			<Button
				variant="outline"
				size="sm"
				class="h-11 xl:h-8"
				onclick={() => {
					driver = true;
				}}><CarTaxiFrontIcon data-icon="inline-start" aria-hidden="true" />Show to driver</Button
			>
		{/if}
		{#each maps as m (m.label)}
			<Button
				variant="outline"
				size="sm"
				class="h-11 xl:h-8"
				href={m.href}
				target="_blank"
				rel="noopener noreferrer">{m.label}</Button
			>
		{/each}
	</div>
</div>

{#if driver}
	<DriverView
		address={a}
		{name}
		onclose={() => {
			driver = false;
		}}
	/>
{/if}
