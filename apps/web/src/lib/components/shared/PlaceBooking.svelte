<!--
	The card's booking, under the place sheet's bar: a calm "Booked" row (day, time with its UTC offset, where, what
	it cost: local currency first, then R$) when a booked itinerary leg names this card, else a quieter "On the
	itinerary, not booked yet" when an unbooked leg does, else nothing. Both link to the leg on the Itinerary
	(`onleg` closes the sheet first). The legs are the only booking record (@atr/shared/trip bookings).
-->
<script lang="ts">
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { bookingFacts, bookingOfPlace, legOffsets, legsOfPlace, timeOf } from '@atr/shared/trip';
	import TimeTz from '#lib/components/shell/TimeTz.svelte';
	import { bookingPrice, fmtDay } from '#lib/features/trip/format.js';
	import { legHref } from '#lib/features/trip/links.js';
	import type { TripLeg } from '#lib/features/trip/types.js';

	interface Props {
		/** The place id. */
		id: string;
		legs: readonly TripLeg[];
		/** Follows the link to the leg (the sheet closes first). */
		onleg: (e: MouseEvent, href: string) => void;
	}

	let { id, legs, onleg }: Props = $props();

	const booked = $derived(bookingOfPlace(legs, id));
	const planned = $derived(booked === null ? (legsOfPlace(legs, id)[0] ?? null) : null);
	const leg = $derived(booked ?? planned);
	const href = $derived(leg === null ? '' : legHref(leg.id));
	const off = $derived(legOffsets(booked, legs));
	const price = $derived(booked === null ? null : bookingPrice(booked));
	const via = $derived(booked === null ? '' : bookingFacts(booked).via);
	const day = $derived(booked === null ? '' : fmtDay(booked.start));
	const cost = $derived(
		price === null ? '' : price.local !== '' ? `${price.local} (${price.brl})` : price.brl,
	);
</script>

{#snippet link()}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- legHref builds href from resolve() -->
	<a
		{href}
		class="group inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none xl:min-h-8"
		onclick={(e) => {
			onleg(e, href);
		}}
		>See it in the itinerary<ArrowRightIcon
			class="size-4 text-muted-foreground transition-transform duration-200 ease-soft motion-safe:group-hover:translate-x-0.5"
			aria-hidden="true"
		/></a
	>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#if booked}
	<div class="border-b border-border/70 bg-card px-3 py-2.5 md:px-4">
		<div
			class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-ok/10 py-1 pr-3 pl-3.5 text-sm"
			data-testid="booked-banner"
		>
			<p class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 py-1.5 text-ink-2 nums">
				<CheckIcon class="size-4 shrink-0 text-ok" aria-hidden="true" />
				<b class="font-semibold text-ok">Booked</b>
				{#if day !== ''}<span aria-hidden="true">·</span><span>{day}</span>{/if}
				{#if timeOf(booked.start) !== ''}<span aria-hidden="true">·</span><TimeTz
						time={booked.start ?? ''}
						offset={off.start}
					/>{/if}
				{#if via !== ''}<span aria-hidden="true">·</span><span>{via}</span>{/if}
				{#if cost !== ''}<span aria-hidden="true">·</span><span>{cost}</span>{/if}
			</p>
			{@render link()}
		</div>
	</div>
{:else if planned}
	<div
		class="flex flex-wrap items-center gap-x-4 border-b border-border/70 bg-card px-4 py-1 text-sm text-muted-foreground md:px-5"
	>
		<p class="min-w-0 flex-1 py-1.5">On the itinerary, not booked yet</p>
		{@render link()}
	</div>
{/if}
