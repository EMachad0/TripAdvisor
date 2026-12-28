<!--
	Book ahead (Today): every stay with no bed, flight not bought, train or ticket still to book and picked card that
	needs a ticket, with the day to book it by. Due rows (book-by within a week, or past) show; the rest fold under
	"Later". A missing bed is one row, with the hostels picked for it folded inside. Below xl only the most urgent
	due rows show until "See all"; one that cannot wait is always among them (bookingRows, firstRows).

	Every row is about something and opens it: a card row opens the card, a leg row opens that leg on the Itinerary.
	When a row has both (a bed with its stay card, a stay card with the stay it would fill) a second button opens the
	other. The ✓ records the booking (owner only): one form, one write to the leg, and the row leaves this list
	because the leg is booked, not because anything is ticked here.
-->
<script lang="ts">
	import BedDoubleIcon from '@lucide/svelte/icons/bed-double';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import PlaneIcon from '@lucide/svelte/icons/plane';
	import RouteIcon from '@lucide/svelte/icons/route';
	import TicketIcon from '@lucide/svelte/icons/ticket';
	import TrainFrontIcon from '@lucide/svelte/icons/train-front';
	import { cn } from '#lib/utils.js';
	import { fmtDay, plural } from '../trip/format.ts';
	import { firstRows, type BookItem, type BookRow } from './booking.ts';

	interface Props {
		items: readonly BookRow[];
		canEdit: boolean;
		/** Open the stay, flight or train on the Itinerary. */
		onopenleg: (id: string) => void;
		onopenplace: (id: string) => void;
		/** Record the booking of a row (owner only): opens the leg form with Status set to Booked. */
		onbook?: ((item: BookItem) => void) | undefined;
	}

	let { items, canEdit, onopenleg, onopenplace, onbook }: Props = $props();

	const due = $derived(items.filter((x) => x.tone !== 'later'));
	const later = $derived(items.filter((x) => x.tone === 'later'));
	const beds = $derived(due.filter((x) => x.kind === 'bed').length);
	let showLater = $state(false);
	const first = $derived(firstRows(due));
	let showAll = $state(false);
	/** The bed whose candidate hostels are open. */
	let openBed: string | null = $state(null);
</script>

{#snippet tick(x: BookItem)}
	{#if canEdit && onbook}
		<button
			type="button"
			class="grid size-11 shrink-0 place-items-center rounded-xl text-ink-3 transition-colors duration-150 ease-soft hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			aria-label={`Record booking: ${x.title}`}
			title="Booked"
			onclick={() => {
				onbook(x);
			}}
		>
			<CheckIcon class="size-4" />
		</button>
	{/if}
{/snippet}

{#snippet row(x: BookRow, folded: boolean)}
	{@const Icon =
		x.kind === 'bed'
			? BedDoubleIcon
			: x.kind === 'flight'
				? PlaneIcon
				: x.kind === 'move'
					? TrainFrontIcon
					: TicketIcon}
	<li
		class={cn('flex flex-wrap items-center gap-1', folded && 'max-xl:hidden')}
		data-testid="book-row"
		data-kind={x.kind}
		data-id={x.id}
		data-leg-id={x.legId ?? undefined}
		data-place-id={x.placeId ?? undefined}
	>
		<button
			type="button"
			class="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-150 ease-soft hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			onclick={() => {
				if (x.kind === 'place') onopenplace(x.id);
				else onopenleg(x.id);
			}}
		>
			<span
				class={cn(
					'mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg',
					x.tone === 'late' && 'bg-destructive/12 text-destructive',
					x.tone === 'soon' && 'bg-amber/14 text-amber',
					x.tone === 'later' && 'bg-muted text-muted-foreground',
				)}
				aria-hidden="true"
			>
				<Icon class="size-4" />
			</span>
			<span class="flex min-w-0 flex-col gap-0.5">
				<b class="text-sm leading-snug font-semibold">{x.title}</b>
				<span
					class={cn(
						'text-xs font-medium nums',
						x.tone === 'late' && 'text-destructive',
						x.tone === 'soon' && 'text-amber',
						x.tone === 'later' && 'text-ink-2',
					)}
					data-testid="book-by">{x.label}{x.optional ? ' · recommended' : ''}</span
				>
				<span class="text-xs leading-relaxed text-ink-3">{x.detail}</span>
			</span>
		</button>
		{#if x.kind !== 'place' && x.placeId !== null}
			{@const placeId = x.placeId}
			<button
				type="button"
				class="grid size-11 shrink-0 place-items-center rounded-xl text-ink-3 transition-colors duration-150 ease-soft hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				aria-label={`Open the card: ${x.title}`}
				title="Card"
				onclick={() => {
					onopenplace(placeId);
				}}
			>
				<TicketIcon class="size-4" />
			</button>
		{:else if x.kind === 'place' && x.legId !== null}
			{@const legId = x.legId}
			<button
				type="button"
				class="grid size-11 shrink-0 place-items-center rounded-xl text-ink-3 transition-colors duration-150 ease-soft hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				aria-label={`Open in the itinerary: ${x.title}`}
				title="Itinerary"
				onclick={() => {
					onopenleg(legId);
				}}
			>
				<RouteIcon class="size-4" />
			</button>
		{/if}
		{@render tick(x)}
		{#if x.options.length > 0}
			{@const open = openBed === x.id}
			<div class="w-full min-w-0 pl-11">
				<button
					type="button"
					class="flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-ink-2 transition-colors duration-150 ease-soft hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:min-h-8"
					aria-expanded={open}
					onclick={() => (openBed = open ? null : x.id)}
				>
					{plural(x.options.length, 'place')} you picked
					<ChevronDownIcon
						class={cn('size-4 transition-transform duration-200 ease-soft', open && 'rotate-180')}
						aria-hidden="true"
					/>
				</button>
				{#if open}
					<ul
						class="flex min-w-0 flex-col border-l border-border/70 pl-1"
						aria-label={`Picked for ${x.title}`}
					>
						{#each x.options as o (o.id)}
							<li class="flex items-center gap-1" data-testid="book-option" data-id={o.id}>
								<button
									type="button"
									class="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 ease-soft hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
									onclick={() => {
										onopenplace(o.id);
									}}
								>
									<b class="text-sm leading-snug font-semibold">{o.title}</b>
									{#if o.hint !== ''}<span class="text-xs leading-relaxed text-ink-3">{o.hint}</span
										>{/if}
								</button>
								{@render tick(o)}
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</li>
{/snippet}

<div class="flex flex-col panel p-1.5">
	{#if due.length > 0}
		{#if beds > 0}
			<p class="mx-1 mt-1 mb-1.5 rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
				<b class="font-semibold">{plural(beds, 'stay')} with no bed booked.</b> If you don’t book {beds ===
				1
					? 'it'
					: 'them'}, you have nowhere to sleep.
			</p>
		{/if}
		<ul class="flex flex-col gap-0.5" aria-label="Book now">
			{#each due as x, i (x.kind + x.id)}{@render row(x, !showAll && i >= first)}{/each}
		</ul>
		{#if due.length > first}
			<button
				type="button"
				class="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:hidden"
				aria-expanded={showAll}
				onclick={() => (showAll = !showAll)}
			>
				<span class="flex-1">{showAll ? 'Show fewer' : `See all ${String(due.length)}`}</span>
				<ChevronDownIcon
					class={cn(
						'size-4 text-ink-2 transition-transform duration-200 ease-soft',
						showAll && 'rotate-180',
					)}
					aria-hidden="true"
				/>
			</button>
		{/if}
	{:else}
		<p class="px-3 py-3 text-sm text-ink-3">
			{items.length === 0
				? 'Nothing left to book: every bed, flight and ticket ahead is booked.'
				: `Nothing to book this week. Next: ${later[0]?.title ?? ''}, by ${fmtDay(later[0]?.by ?? '')}.`}
		</p>
	{/if}

	{#if later.length > 0}
		<div class="mt-1 border-t border-border/70 pt-1">
			<button
				type="button"
				class="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-ink-2 transition-colors duration-150 ease-soft hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				aria-expanded={showLater}
				onclick={() => (showLater = !showLater)}
			>
				<span class="flex-1"
					><b class="font-semibold text-foreground">Later: {plural(later.length, 'booking')}</b> ·
					next by
					{fmtDay(later[0]?.by ?? '')}</span
				>
				<ChevronDownIcon
					class={cn(
						'size-4 transition-transform duration-200 ease-soft',
						showLater && 'rotate-180',
					)}
					aria-hidden="true"
				/>
			</button>
			{#if showLater}
				<ul class="flex flex-col gap-0.5" aria-label="Book later">
					{#each later as x (x.kind + x.id)}{@render row(x, false)}{/each}
				</ul>
			{/if}
		</div>
	{/if}
	<p class="mt-1 border-t border-border/70 px-3 pt-2.5 pb-2 text-xs leading-relaxed text-ink-3">
		Book-by days: a bed a week before check-in (a month when a night falls on New Year’s Eve or
		Lunar New Year), a flight three weeks before, a train a week before, a card by its own lead time
		or deadline. A row leaves when its booking is recorded (✓), or when its card is called Skip.
	</p>
</div>
