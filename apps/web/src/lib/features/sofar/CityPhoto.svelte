<!--
	A city as one large photo with its name on it. The whole photo opens the city's area page when it has one.
	The image is CardImage (srcset, so the phone loads the width it shows, and the offline copy answers with the one it
	saved). When the shared Photo.svelte lands (loading states), switch it here and in Contents and Been.
-->
<script lang="ts">
	import CardImage from '#lib/features/cards/CardImage.svelte';
	import { cn } from '#lib/utils.js';
	import { nightsText, type City } from './model.ts';

	interface Props {
		city: City;
		sizes: string;
		/** "Now", "Next, tomorrow"; '' for none. */
		badge?: string;
		class?: string;
		onopen: (area: string) => void;
	}

	let { city, sizes, badge = '', class: className, onopen }: Props = $props();
	const area = $derived(city.area);
</script>

<div
	class={cn(
		'relative isolate overflow-hidden rounded-2xl bg-muted shadow-soft md:rounded-3xl',
		className,
	)}
>
	<CardImage image={city.photo} alt="" {sizes}>
		{#snippet fallback()}
			<span aria-hidden="true" class="absolute inset-0 bg-linear-150 from-cat to-cat/40"></span>
		{/snippet}
	</CardImage>
	<div
		class="pointer-events-none absolute inset-0 bg-linear-to-t from-scrim/80 via-scrim/30 via-45% to-transparent"
		aria-hidden="true"
	></div>
	{#if badge !== ''}
		<span
			class="absolute top-4 left-4 rounded-full bg-card/90 px-3 py-1.5 text-xs font-semibold text-cat shadow-flat md:top-5 md:left-5"
			>{badge}</span
		>
	{/if}
	<div
		class="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 text-on-scrim md:flex-row md:items-end md:justify-between md:gap-6 md:p-7"
	>
		<div class="min-w-0">
			<p class="mb-1.5 text-sm font-medium text-on-scrim/85">{city.flag} {city.country}</p>
			<h2 class="font-serif text-5xl leading-none font-semibold tracking-tight md:text-6xl">
				{city.name}
			</h2>
			{#if city.local !== null && city.local !== city.name}
				<p class="mt-2 text-lg text-on-scrim/85" lang={city.lang}>{city.local}</p>
			{/if}
		</div>
		<p class="shrink-0 text-sm text-on-scrim/85 nums md:text-right">
			{#if city.dates !== ''}<b class="block font-serif text-xl font-semibold text-on-scrim"
					>{city.dates}</b
				>{/if}
			{nightsText(city)}
		</p>
	</div>
	{#if area !== null}
		<button
			type="button"
			class="absolute inset-0 rounded-2xl outline-none focus-visible:inset-ring-4 focus-visible:inset-ring-ring md:rounded-3xl"
			aria-label={`About ${city.name}`}
			onclick={() => {
				onopen(area);
			}}
		></button>
	{/if}
</div>
