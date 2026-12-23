<!-- How the traveler got to a city: each flight, train or layover on its own line, beside a thread that joins it to
	the city below. -->
<script lang="ts">
	import BusIcon from '@lucide/svelte/icons/bus-front';
	import CarIcon from '@lucide/svelte/icons/car-front';
	import CoffeeIcon from '@lucide/svelte/icons/coffee';
	import PlaneIcon from '@lucide/svelte/icons/plane';
	import RouteIcon from '@lucide/svelte/icons/route';
	import ShipIcon from '@lucide/svelte/icons/ship';
	import TrainIcon from '@lucide/svelte/icons/train-front';
	import type { Step } from './model.ts';

	interface Props {
		steps: readonly Step[];
		/** The city they lead to. */
		to: string;
	}

	let { steps, to }: Props = $props();
	const ICON: Readonly<Record<Step['kind'], typeof PlaneIcon>> = {
		plane: PlaneIcon,
		train: TrainIcon,
		bus: BusIcon,
		ferry: ShipIcon,
		car: CarIcon,
		layover: CoffeeIcon,
		other: RouteIcon,
	};
</script>

{#if steps.length > 0}
	<ul class="flex flex-col py-3 pl-3 md:py-4 md:pl-6" aria-label={`The way to ${to}`}>
		{#each steps as s (s.id)}
			{@const Icon = ICON[s.kind]}
			<li class="step relative flex items-center gap-3.5 py-1.5" data-step={s.kind}>
				<span
					class="relative z-1 grid size-8 shrink-0 place-items-center rounded-full border border-border bg-card text-cat"
					><Icon class="size-4" aria-hidden="true" /></span
				>
				<p class="min-w-0 text-sm text-muted-foreground">
					<b class="font-semibold text-foreground">{s.label}</b>
					{#if s.way !== ''}<span>{s.way}</span>{/if}
					{#if s.time !== ''}<span class="whitespace-nowrap nums">· {s.time}</span>{/if}
				</p>
			</li>
		{/each}
	</ul>
{:else}
	<!-- no ride in the itinerary: only the space between two photos -->
	<div class="h-5 md:h-6"></div>
{/if}

<style>
	/* the thread: from the photo above, through every icon, to the photo below */
	.step::before {
		content: '';
		position: absolute;
		left: calc(1rem - 1px);
		top: -0.75rem;
		bottom: -0.75rem;
		width: 2px;
		background: color-mix(in oklch, var(--cat) 35%, transparent);
	}
</style>
