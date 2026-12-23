<!--
	One country of the trip, beside the map: its days, and its stops in order with their dates. Slept there: a tick;
	there now: filled, with "Now"; ahead: an open ring; from the plan only: dashed, and it says so. The title zooms the
	map to the country, a stop opens its card. Read only: the plan is edited in LegCard.svelte.
-->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import MapIcon from '@lucide/svelte/icons/map';
	import MapPinnedIcon from '@lucide/svelte/icons/map-pinned';
	import { cn } from '#lib/utils.js';
	import { fmtDate, fmtWeek, plural, stopWhen, type Leg } from './model.ts';

	interface Props {
		leg: Leg;
		/** The map shows this country. */
		on: boolean;
		onzoom: (cid: string) => void;
		oncity: (key: string) => void;
		/** The city map of a stop, or null when it has none. */
		citymap: (key: string) => string | null;
	}

	let { leg, on, onzoom, oncity, citymap }: Props = $props();
	const c = $derived(leg.c);
	const musts = $derived(leg.open > 0 ? leg.others.filter((x) => x.verdict === 'must') : []);
	/** A separator that keeps its spaces at the start of an {#if} block (Svelte trims literal ones there). */
	const SEP = ' · ';
</script>

<section
	class={cn(
		'scroll-mt-4 panel p-4 transition-shadow duration-200 3xl:p-5',
		on && 'border-cat/60 ring-3 ring-cat/15',
	)}
	data-leg={leg.id}
	aria-label="{c.name} leg"
>
	<button
		type="button"
		class="group flex min-h-11 w-full min-w-0 items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-note"
		aria-label="Show {c.name} on the map"
		data-leg-title
		onclick={() => {
			onzoom(c.id);
		}}
	>
		<span class="grid min-w-0 gap-0.5">
			<b
				class="truncate font-serif text-xl leading-tight font-semibold tracking-tight transition-colors group-hover:text-cat"
				>{c.flag} {c.name}</b
			>
			<small class="text-xs text-muted-foreground nums"
				>{#if leg.nights > 0}{fmtWeek(leg.from)} – {fmtWeek(leg.to)}{SEP}{plural(
						leg.nights,
						'night',
					)}{:else}{fmtWeek(leg.from)}{/if}</small
			>
		</span>
		<MapPinnedIcon
			class={cn(
				'ml-auto size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
				on && 'text-cat opacity-100',
			)}
			aria-hidden="true"
		/>
	</button>

	{#if leg.stops.length > 0}
		<ol class="mt-2 grid gap-1">
			{#each leg.stops as s (s.key)}
				{@const mapHref = citymap(s.key)}
				<li
					class={cn(
						'stop relative flex items-center gap-x-3 rounded-xl py-1.5 pr-1 pl-1.5 transition-colors hover:bg-muted/60',
						s.state === 'here' && 'bg-cat/10 hover:bg-cat/15',
						s.state === 'past' && 'is-done',
					)}
					data-stop={s.key}
					data-state={s.state}
					data-source={s.source}
					aria-current={s.state === 'here' ? 'location' : undefined}
				>
					<span
						class={cn(
							'relative z-1 grid size-7 flex-none place-items-center rounded-full text-xs font-bold nums',
							s.state === 'ahead'
								? 'border-2 border-cat/60 bg-card text-cat'
								: 'bg-cat text-primary-foreground',
							s.source === 'plan' && 'border-dashed',
							s.state === 'here' && 'ring-4 ring-cat/25',
						)}
						>{#if s.state === 'past'}<CheckIcon class="size-4" aria-hidden="true" /><span
								class="sr-only">Done, stop {s.n}</span
							>{:else}{s.n}{/if}</span
					>
					<button
						type="button"
						class="group grid min-h-11 min-w-0 flex-1 content-center gap-0.5 rounded-lg py-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-note"
						onclick={() => {
							oncity(s.key);
						}}
					>
						<b
							class="text-base leading-tight font-semibold text-pretty break-words transition-colors group-hover:text-cat"
							>{s.name}</b
						>
						<small class="text-xs/snug text-muted-foreground nums"
							>{stopWhen(s)}{#if s.source === 'plan'}{SEP}<em class="not-italic" data-from-plan
									>from the plan, no stay yet</em
								>{/if}{#if !s.located}{SEP}<em class="text-warn">no coordinates, not on the map</em
								>{/if}</small
						>
					</button>
					{#if mapHref !== null}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() by RouteView -->
						<a
							href={mapHref}
							class="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-cat pointer-coarse:size-11"
							aria-label={`City map of ${s.name}`}
							title="City map"
							data-stop-citymap><MapIcon class="size-4" /></a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
					{#if s.nights !== 0}
						<span
							class={cn(
								'shrink-0 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap nums',
								s.state === 'here'
									? 'bg-cat text-primary-foreground'
									: s.nights
										? 'bg-muted text-foreground'
										: 'text-muted-foreground italic',
							)}
							data-stop-nights
							>{s.state === 'here'
								? 'Now'
								: s.nights
									? plural(s.nights, 'night')
									: 'nights open'}</span
						>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}

	{#if leg.open > 0}
		<p
			class="mt-2 border-t border-dashed border-cat/40 pt-2.5 text-sm text-muted-foreground nums"
			data-open-nights
		>
			{plural(leg.open, 'night')} with no stay in the itinerary yet{#if leg.stops.length === 0},
				from
				{fmtDate(leg.from)}{/if}.{#if musts.length > 0}
				<span data-unplaced
					>{plural(musts.length, 'Must city', 'Must cities')} not placed: {musts
						.map((x) => x.name)
						.join(', ')}.</span
				>
			{/if}
		</p>
	{/if}
</section>

<style>
	/* the stops read as a line: a thin rule joins each one to the next, darker where the traveler has been */
	.stop:not(:last-child)::after {
		content: '';
		position: absolute;
		left: calc(0.375rem + 0.875rem - 1px);
		top: calc(50% + 0.875rem);
		bottom: calc(-50% + 0.75rem);
		width: 2px;
		border-radius: 1px;
		background: color-mix(in oklch, var(--cat) 30%, transparent);
	}
	.stop.is-done:not(:last-child)::after {
		background: var(--cat);
	}
</style>
