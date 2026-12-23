<!-- The places ticked as been there in one city, each with its photo. A strip that scrolls sideways on a phone, a grid
	from the unfolded screen up. A photo opens the place. -->
<script lang="ts">
	import CardImage from '#lib/features/cards/CardImage.svelte';
	import type { ContentPlace } from '#lib/content/types.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		places: readonly ContentPlace[];
		city: string;
		onopen: (id: string) => void;
	}

	let { places, city, onopen }: Props = $props();
	/** Whole rows where the count allows: twos for a pair, threes, else fours. */
	const cols = $derived(
		places.length === 2
			? 'md:grid-cols-2'
			: places.length % 4 === 0 || places.length > 6
				? 'md:grid-cols-4'
				: 'md:grid-cols-3',
	);
</script>

<ul
	class={cn(
		'-mx-4 no-scrollbar flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 md:mx-0 md:grid md:gap-3 md:overflow-visible md:px-0',
		cols,
		places.length === 1
			? 'xl:grid-cols-1'
			: places.length > 6
				? 'xl:grid-cols-3'
				: 'xl:grid-cols-2',
	)}
	aria-label={`Been in ${city}`}
>
	{#each places as p (p.id)}
		<li class="w-40 shrink-0 snap-start md:w-auto" data-cat={p.category} data-been={p.id}>
			<button
				type="button"
				class="group flex w-full flex-col gap-2 rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring"
				onclick={() => {
					onopen(p.id);
				}}
			>
				<span class="relative block aspect-4/3 w-full overflow-hidden rounded-xl bg-muted">
					<CardImage image={p.card.cover} alt="" sizes="(max-width: 703px) 160px, 330px">
						{#snippet fallback()}
							<span
								aria-hidden="true"
								class="absolute inset-0 grid place-items-center bg-linear-150 from-cat/70 to-cat/25 text-3xl"
								>{p.card.categoryIcon}</span
							>
						{/snippet}
					</CardImage>
				</span>
				<span
					class="line-clamp-2 px-0.5 text-sm leading-snug font-medium text-pretty text-foreground transition-colors xl:group-hover:text-cat"
					>{p.short ?? p.name}</span
				>
			</button>
		</li>
	{/each}
</ul>
