<!--
	Trip > So far: the page to hand to someone who asks "where have you been, where next?". The first screen answers it
	alone: the headline, where the traveler is, the totals and a slice per city. Then a chapter per city slept in, in
	order: how the traveler got there, one large photo, the places ticked as been. What comes next closes it.
	Before the trip it shows what is coming; after it, the whole trip. Everything comes from the content and the stays
	(model.ts), so it works offline with what the phone has saved. Read only.
	Phone and Fold: one column. From xl the ticked places sit beside the photo.
-->
<script lang="ts">
	import MapIcon from '@lucide/svelte/icons/map';
	import { journey as journeyOf, stampAt } from '@atr/shared/trip';
	import { resolve } from '$app/paths';
	import PlaceSheet from '#lib/components/shared/PlaceSheet.svelte';
	import type { SheetTarget } from '#lib/components/shared/PlaceSheet.types.js';
	import TimeTz from '#lib/components/shell/TimeTz.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import CardImage from '#lib/features/cards/CardImage.svelte';
	import { planOf } from '#lib/features/routemap/trip-legs.js';
	import { Now } from '#lib/features/trip/now.svelte.js';
	import { TripData } from '#lib/features/trip/trip-data.svelte.js';
	import { cn } from '#lib/utils.js';
	import Been from './Been.svelte';
	import CityPhoto from './CityPhoto.svelte';
	import Contents from './Contents.svelte';
	import Steps from './Steps.svelte';
	import { nightsText, story } from './model.ts';

	const app = getAppData();
	const trip = new TripData(app);
	const now = new Now();

	const countries = $derived(app.route.countries);
	const visited = $derived(
		trip.col('visited').map((v) => ({ id: v.id, at: typeof v['at'] === 'string' ? v['at'] : '' })),
	);
	const s = $derived(
		story(
			journeyOf(trip.legs, planOf(countries, app.content), now.ms),
			countries,
			app.content,
			visited,
		),
	);
	const mapHref = resolve('/(app)/trip/map');

	let sheet = $state<SheetTarget | null>(null);
	const openArea = (id: string): void => {
		sheet = { kind: 'area', id };
	};
	const openPlace = (id: string): void => {
		sheet = { kind: 'place', id };
	};
</script>

<section class="page-wide" data-testid="so-far" data-phase={trip.loading ? undefined : s.phase}>
	{#if trip.loading}
		<div class="flex flex-col gap-5" aria-busy="true" aria-label="Loading the trip">
			<Skeleton class="h-11 w-96 max-w-full" />
			<Skeleton class="h-5 w-72 max-w-full" />
			<Skeleton class="h-96 w-full" />
		</div>
	{:else if trip.error}
		<h1 class="mb-4 font-serif text-3xl font-semibold tracking-tight md:text-5xl">So far</h1>
		<Alert.Root variant="destructive">
			<Alert.Title>The trip data isn’t answering</Alert.Title>
			<Alert.Description>{trip.error.message}</Alert.Description>
		</Alert.Root>
	{:else}
		<header class="mb-5 md:mb-6">
			<h1
				class="font-serif text-4xl leading-none font-semibold tracking-tight md:text-5xl 3xl:text-6xl"
			>
				{s.title},
				<em class="font-normal text-cat">{s.accent}</em>
			</h1>
			<p class="mt-3 text-base text-muted-foreground md:text-lg" data-testid="lede">
				{#if s.ride}
					On the {s.ride.step.label.toLowerCase()} from {s.ride.from} to {s.ride
						.to}{#if s.ride.arr !== null}, arriving <TimeTz
							time={stampAt(s.ride.arr, s.ride.offset)}
							offset={s.ride.offset}
						/>{/if}.
				{:else}{s.lede}{/if}
			</p>
			{#if s.totals.length > 0}
				<dl
					class="mt-4 grid grid-cols-4 gap-x-4 gap-y-3 md:mt-5 md:flex md:flex-wrap md:gap-x-9"
					data-testid="totals"
				>
					{#each s.totals as t (t.key)}
						<div
							class={cn('flex flex-col-reverse', t.key === 'km' && 'col-span-2')}
							data-total={t.key}
						>
							<dt class="text-xs text-muted-foreground">{t.label}</dt>
							<dd class="font-serif text-2xl leading-tight font-semibold nums md:text-3xl">
								{t.value}
							</dd>
						</div>
					{/each}
				</dl>
			{/if}
		</header>

		{#if s.phase === 'none'}
			<p class="rounded-2xl border border-dashed border-border px-5 py-6 text-muted-foreground">
				Add the first stay in the Itinerary and the story starts here.
			</p>
		{:else}
			{#if s.chapters.length > 0}
				<Contents cities={s.chapters} next={s.next} />
			{/if}

			<div class={cn('flex flex-col', s.chapters.length > 0 && 'mt-4')}>
				{#each s.chapters as c (c.id)}
					<article id={c.anchor} class="scroll-mt-4" aria-label={c.name} data-chapter={c.id}>
						<Steps steps={c.steps} to={c.name} />
						<div
							class={cn(
								'grid gap-4 md:gap-5',
								c.been.length > 0 && 'xl:grid-cols-12 xl:items-start',
							)}
						>
							<CityPhoto
								city={c}
								badge={c.here ? 'Now' : ''}
								sizes="(max-width: 1279px) 100vw, 60vw"
								onopen={openArea}
								class={cn(
									'aspect-4/5 md:aspect-3/2',
									c.been.length > 0 ? 'xl:sticky xl:top-6 xl:col-span-7' : 'xl:aspect-21/9',
								)}
							/>
							{#if c.been.length > 0}
								<div class="min-w-0 xl:col-span-5">
									<Been places={c.been} city={c.name} onopen={openPlace} />
								</div>
							{/if}
						</div>
					</article>
				{/each}

				{#if s.next}
					<article
						id={s.next.anchor}
						class="scroll-mt-4"
						aria-label={s.next.name}
						data-next={s.next.id}
					>
						<Steps steps={s.next.steps} to={s.next.name} />
						<CityPhoto
							city={s.next}
							badge={s.ride
								? 'On the way there'
								: `Next${s.next.when === '' ? '' : `, ${s.next.when}`}`}
							sizes="100vw"
							onopen={openArea}
							class="aspect-4/5 md:aspect-3/2 xl:aspect-21/9"
						/>
					</article>
				{/if}
			</div>

			{#if s.later.length > 0}
				<section class="mt-9 md:mt-12" aria-labelledby="after-that">
					<h2
						id="after-that"
						class="mb-4 font-serif text-2xl font-semibold tracking-tight md:text-3xl"
					>
						After that
					</h2>
					<ol class="grid gap-3 md:grid-cols-3 xl:grid-cols-4 3xl:grid-cols-6">
						{#each s.later as c (c.id)}
							<li class="flex items-center gap-3.5 md:flex-col md:items-stretch md:gap-2.5">
								<span
									class="relative block aspect-square w-20 shrink-0 overflow-hidden rounded-xl bg-muted md:aspect-3/2 md:w-auto"
								>
									<CardImage image={c.photo} alt="" sizes="(max-width: 703px) 80px, 360px">
										{#snippet fallback()}
											<span
												aria-hidden="true"
												class="absolute inset-0 grid place-items-center bg-linear-150 from-cat/70 to-cat/25 text-2xl"
												>{c.flag}</span
											>
										{/snippet}
									</CardImage>
								</span>
								<span class="min-w-0">
									<b class="block font-serif text-xl leading-tight font-semibold tracking-tight"
										>{c.name}</b
									>
									<span class="text-sm text-muted-foreground nums"
										>{[c.country, c.dates, c.dates === '' ? '' : nightsText(c)]
											.filter((x) => x !== '' && x !== c.name)
											.join(' · ')}</span
									>
								</span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}

			<p class="mt-8 md:mt-10">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
				<Button href={mapHref} variant="outline" size="lg" class="pointer-coarse:h-11"
					><MapIcon />See it on the map</Button
				>
			</p>
		{/if}
	{/if}
</section>

<PlaceSheet
	target={sheet}
	onclose={() => {
		sheet = null;
	}}
/>
