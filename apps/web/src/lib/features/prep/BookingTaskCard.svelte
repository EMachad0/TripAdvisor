<!--
	A booking task on the To do page, read from the itinerary (model.ts bookingTasks): a required Book ahead row
	still to book, or a booked leg. It has no tick box and no pen, since a booking is recorded on its leg and only
	there. The title goes to what it is about: the card's sheet for a card, else the leg on the Itinerary. A small
	line says where the task comes from.
-->
<script lang="ts">
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import TicketIcon from '@lucide/svelte/icons/ticket';
	import { cn } from '#lib/utils.js';
	import RichText from '../money/RichText.svelte';
	import { legHref } from '../trip/links.ts';
	import type { TaskRow } from './model.ts';

	interface Props {
		task: TaskRow;
		/** Open a card's sheet. */
		onplace: (id: string) => void;
	}

	let { task, onplace }: Props = $props();

	const done = $derived(task.status === 'done');
	const titleClass = $derived(
		cn(
			'-my-2.5 rounded-md py-2.5 text-left leading-6 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring xl:-my-1 xl:py-1',
			done && 'text-muted-foreground',
		),
	);
</script>

<li
	class="flex flex-col px-4 py-3 md:px-5"
	data-testid="booking-task"
	data-id={task.id}
	data-done={done}
	data-derived="true"
	data-leg={task.legId ?? undefined}
	data-place={task.placeId ?? undefined}
>
	<div class="flex items-start gap-3">
		<div class="flex h-6 w-5 shrink-0 items-center justify-center" aria-hidden="true">
			{#if done}
				<CircleCheckIcon class="size-5 text-ok" />
			{:else}
				<TicketIcon class="size-4.5 text-muted-foreground" />
			{/if}
		</div>
		<div class="flex min-w-0 flex-1 flex-col gap-1">
			{#if task.link?.kind === 'place'}
				{@const id = task.link.id}
				<button
					type="button"
					class={titleClass}
					aria-label={`Open the card: ${task.title}`}
					onclick={() => {
						onplace(id);
					}}>{task.title}</button
				>
			{:else if task.link?.kind === 'leg'}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- legHref builds href from resolve() -->
				<a
					href={legHref(task.link.id)}
					class={titleClass}
					aria-label={`Open in the itinerary: ${task.title}`}>{task.title}</a
				>
			{:else}
				<span class={cn('leading-6 font-medium', done && 'text-muted-foreground')}
					>{task.title}</span
				>
			{/if}
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				{#if task.when !== null}
					<span
						class={cn(
							'inline-flex items-center gap-1 text-xs font-medium nums',
							task.when.tone === 'late' && 'text-destructive',
							task.when.tone === 'soon' && 'text-amber',
							task.when.tone === 'open' && 'text-ink-2',
							task.when.tone === 'wait' && 'text-muted-foreground',
						)}
						data-testid="when"
						data-tone={task.when.tone}
					>
						<CalendarClockIcon class="size-3.5 shrink-0" aria-hidden="true" />{task.when.label}
					</span>
				{/if}
				<span class="text-xs text-muted-foreground" data-testid="task-hint">{task.hint}</span>
			</div>
			{#if task.note !== ''}
				<RichText
					text={task.note}
					class={cn(
						'max-w-prose text-sm leading-relaxed text-muted-foreground',
						done && 'text-ink-3',
					)}
				/>
			{/if}
		</div>
	</div>
</li>
