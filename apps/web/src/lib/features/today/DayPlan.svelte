<!--
	A travel day in order, one line per step: leave the place you are in, each move, the next bed. It is the short
	version of the cards under it, so the whole day fits one phone screen; a line scrolls to its card.
-->
<script lang="ts">
	import BedDoubleIcon from '@lucide/svelte/icons/bed-double';
	import CheckIcon from '@lucide/svelte/icons/check';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import RouteIcon from '@lucide/svelte/icons/route';
	import TimeTz from '#lib/components/shell/TimeTz.svelte';
	import Chip from '#lib/features/trip/components/Chip.svelte';
	import { cn } from '#lib/utils.js';
	import type { StepLine } from './model.ts';

	interface Props {
		steps: readonly StepLine[];
	}

	let { steps }: Props = $props();
	const next = $derived(steps.findIndex((s) => s.state !== 'done'));

	function show(id: string): void {
		document.getElementById(`leg-${id}`)?.scrollIntoView({ block: 'center' });
	}
</script>

<ol class="flex flex-col panel p-1.5" aria-label="The day in order">
	{#each steps as s, i (`${s.kind}-${s.id}`)}
		{@const Icon =
			s.state === 'done'
				? CheckIcon
				: s.kind === 'leave'
					? LogOutIcon
					: s.kind === 'bed'
						? BedDoubleIcon
						: RouteIcon}
		<li data-step={s.kind} data-state={s.state} aria-current={i === next ? 'step' : undefined}>
			<button
				type="button"
				class={cn(
					'flex min-h-11 w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-200 ease-soft hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
					i === next && 'bg-cat/8',
				)}
				onclick={() => {
					show(s.id);
				}}
			>
				<span
					class={cn(
						'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full',
						s.state === 'done' ? 'bg-muted text-ink-3' : 'bg-cat/12 text-cat',
					)}
					aria-hidden="true"><Icon class="size-3.5" /></span
				>
				<span class="min-w-0 flex-1">
					<span
						class={cn(
							'block text-sm leading-snug font-semibold wrap-anywhere md:text-base',
							s.state === 'done' && 'font-medium text-ink-3',
						)}
						>{#if s.state === 'done'}<span class="sr-only">Done: </span>{/if}{s.title}</span
					>
					{#if s.detail !== ''}
						<span class="block text-sm wrap-anywhere text-muted-foreground nums">{s.detail}</span>
					{/if}
				</span>
				<span class="flex shrink-0 flex-col items-end gap-1 pt-px text-sm font-semibold nums">
					{#if s.time !== ''}
						<span class={cn('whitespace-nowrap', s.state === 'done' && 'text-ink-3')}
							>{#if s.by}<span class="font-medium text-muted-foreground">by&#32;</span>{/if}<TimeTz
								time={s.time}
								offset={s.offset}
							/></span
						>
					{/if}
					{#if s.state === 'now'}<Chip tone="ok">{s.moving ? 'On the way' : 'Now'}</Chip>{/if}
				</span>
			</button>
		</li>
	{/each}
</ol>
