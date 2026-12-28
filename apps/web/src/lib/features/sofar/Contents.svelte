<!--
	The trip at a glance: every city slept in as a tall slice of its photo, in order, with the next one at the end. A
	slice jumps to its chapter. Slices share the width and wrap into rows once they would get too thin to read.
-->
<script lang="ts">
	import CardImage from '#lib/features/cards/CardImage.svelte';
	import { cn } from '#lib/utils.js';
	import type { City } from './model.ts';

	interface Props {
		cities: readonly City[];
		next: City | null;
	}

	let { cities, next }: Props = $props();
	const slices = $derived([
		...cities.map((c) => ({ c, tag: c.here ? 'Now' : '' })),
		...(next ? [{ c: next, tag: 'Next' }] : []),
	]);
	/** Where a long strip breaks into its second row, below xl. */
	const half = $derived(slices.length > 7 ? Math.ceil(slices.length / 2) : -1);
</script>

<nav aria-label="Cities">
	<ol class={cn('strip', slices.length > 7 && 'is-long')}>
		{#each slices as { c, tag }, i (c.id)}
			{#if i === half}<li class="break" aria-hidden="true"></li>{/if}
			<li class={cn('slice', tag === 'Now' && 'is-now')}>
				<a
					href={`#${c.anchor}`}
					aria-label={[c.name, c.dates, tag].filter((x) => x !== '').join(', ')}
					class="group relative isolate block h-full overflow-hidden rounded-xl bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring"
				>
					<CardImage image={c.photo} alt="" sizes="(max-width: 703px) 456px, 680px">
						{#snippet fallback()}
							<span aria-hidden="true" class="absolute inset-0 bg-linear-150 from-cat to-cat/40"
							></span>
						{/snippet}
					</CardImage>
					<span
						class="absolute inset-0 bg-linear-to-t from-scrim/80 via-scrim/25 to-transparent transition-opacity duration-200 xl:group-hover:opacity-80"
						aria-hidden="true"
					></span>
					<span class="name font-serif font-semibold text-on-scrim" aria-hidden="true"
						>{c.name}</span
					>
					{#if tag !== ''}
						<span
							class="absolute inset-x-0 top-2.5 mx-auto w-fit rounded-full bg-card/90 px-2 py-0.5 text-2xs font-semibold text-cat"
							aria-hidden="true">{tag}</span
						>
					{/if}
				</a>
			</li>
		{/each}
	</ol>
</nav>

<style>
	.strip {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}
	.slice {
		flex: 1 1 2.25rem;
		height: 19rem;
	}
	.break {
		flex: 0 0 100%;
		margin-top: -0.375rem;
	}
	.is-now {
		flex-grow: 1.7;
	}
	.is-long .slice {
		height: 11rem;
	}
	/* the name runs up the slice, so it reads at any width */
	.name {
		position: absolute;
		bottom: 0.875rem;
		left: 50%;
		writing-mode: vertical-rl;
		transform: translateX(-50%) rotate(180deg);
		font-size: 1.375rem;
		line-height: 1;
		letter-spacing: -0.01em;
		white-space: nowrap;
	}
	.is-long .name {
		font-size: 1.125rem;
	}
	@media (min-width: 44rem) {
		.break {
			margin-top: -0.5rem;
		}
		.strip {
			gap: 0.5rem;
		}
		.slice {
			flex-basis: 3.5rem;
			height: clamp(18rem, calc(100svh - 24.5rem), 27rem);
		}
		.is-long .slice {
			height: clamp(11rem, calc((100svh - 25rem) / 2), 14rem);
		}
		.name {
			font-size: 1.875rem;
		}
		.is-long .name {
			font-size: 1.375rem;
		}
	}
	@media (min-width: 80rem) {
		.strip:not(.is-long) .slice,
		.is-long .slice {
			height: clamp(20rem, calc(100svh - 26rem), 34rem);
		}
		.break {
			display: none;
		}
		.is-long .name {
			font-size: 1.75rem;
		}
	}
</style>
