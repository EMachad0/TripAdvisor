<!--
	What the app already knows about a card, shown in the sheet while its full page is on its way (or did not load):
	photo, names, why, cost, time, dates, hours, booking and the map link; for an area its days, cost and winter note.
	All of it is in the content model on the device; only the photo asks the network.
-->
<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import TzText from '#lib/components/shell/TzText.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import CardImage from '#lib/features/cards/CardImage.svelte';
	import { langOf } from '#lib/features/cards/lang.js';
	import { mapUrl } from '#lib/features/places/model.js';
	import { fmtDay } from '#lib/features/trip/format.js';
	import type { SheetTarget } from './PlaceSheet.types.ts';

	interface Props {
		target: SheetTarget;
		/** Grey bars stand for the rest of the page. */
		loading: boolean;
	}

	let { target, loading }: Props = $props();
	const app = getAppData();

	const place = $derived(
		target.kind === 'place' ? app.content.places.find((p) => p.id === target.id) : undefined,
	);
	const area = $derived(
		target.kind === 'area' ? app.content.areas.find((a) => a.id === target.id) : undefined,
	);

	const head = $derived.by(() => {
		if (place !== undefined)
			return {
				name: place.name,
				local: place.name_local,
				lang: place.card.lang,
				image: place.card.cover,
				glyph: place.card.categoryIcon,
				where: [place.card.categoryLabel, place.cityName, place.area ?? ''],
				why: place.why ?? null,
				tz: place.tz,
			};
		if (area !== undefined)
			return {
				name: area.name,
				local: area.name_local,
				lang: langOf(area.country),
				image: area.image,
				glyph: area.flag,
				where: [
					app.content.countries.find((c) => c.id === area.country)?.name ?? '',
					area.region ?? '',
				],
				why: area.why,
				tz: area.tz,
			};
		return null;
	});

	interface Fact {
		label: string;
		value: string;
	}
	/** Short ones: a number or a few words each. */
	const tiles = $derived.by((): Fact[] => {
		const out: Fact[] = [];
		if (place !== undefined) {
			const night = place.card.stay && place.brl > 0 ? ' / night' : '';
			const local = place.card.costLocal === place.costLabel ? '' : place.card.costLocal;
			out.push(
				{ label: 'Cost', value: `${place.costLabel}${night}${local === '' ? '' : ` · ${local}`}` },
				{ label: 'Time needed', value: place.card.timeNeeded ?? '' },
				{ label: 'When', value: place.whenLabel ?? '' },
			);
		}
		if (area !== undefined)
			out.push(
				{ label: 'Suggested', value: area.daysLabel },
				{ label: 'Cost', value: area.costLabel },
			);
		return out.filter((f) => f.value !== '');
	});
	/** Sentences: one row each. */
	const rows = $derived.by((): Fact[] => {
		const out: Fact[] = [];
		if (place !== undefined) {
			const b = place.booking;
			const by = b.deadline === undefined ? '' : `Book by ${fmtDay(b.deadline)}`;
			out.push(
				{ label: 'Hours', value: place.facts.hours ?? '' },
				{
					label: 'Booking',
					value:
						b.level === 'none' && b.badge === null
							? ''
							: [b.badge ?? '', by, b.lead_time ?? ''].filter((s) => s !== '').join(' · '),
				},
			);
		}
		if (area !== undefined) out.push({ label: 'Highlights', value: area.highlights.join(' · ') });
		return out.filter((f) => f.value !== '');
	});
	const map = $derived(place === undefined ? null : mapUrl(place));
</script>

<div class="absolute inset-0 overflow-y-auto overscroll-contain pb-28">
	{#if head === null}
		<div class="h-64 w-full bg-muted motion-safe:animate-pulse md:h-96"></div>
	{:else}
		<div class="relative h-64 w-full overflow-hidden bg-muted md:h-96" data-sheet-photo>
			<CardImage image={head.image} sizes="100vw" eager>
				{#snippet fallback()}
					<span
						aria-hidden="true"
						class="absolute inset-0 grid place-items-center bg-linear-150 from-cat/80 to-cat/30 pb-16 text-6xl"
						>{head.glyph}</span
					>
				{/snippet}
			</CardImage>
			<div
				class="absolute inset-0 bg-linear-to-t from-scrim/80 via-scrim/30 via-45% to-scrim/0 to-80%"
				aria-hidden="true"
			></div>
			<div class="absolute inset-x-0 bottom-0 mx-auto max-w-3xl px-4 pb-5 text-on-scrim md:px-6">
				<p class="text-xs font-semibold opacity-90 md:text-sm">
					{head.where.filter((s) => s !== '').join(' · ')}
				</p>
				<h2 class="mt-1 font-serif text-3xl leading-tight font-semibold md:text-5xl">
					{head.name}
				</h2>
				{#if head.local !== null}
					<p lang={head.lang} class="mt-1 text-base opacity-90 md:text-lg">{head.local}</p>
				{/if}
			</div>
		</div>
	{/if}

	<div class="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-5 md:gap-6 md:px-6 md:py-7">
		{#if head !== null && head.why !== null}
			<p class="font-serif text-lg leading-relaxed text-ink-2 md:text-xl">
				<TzText text={head.why} offset={head.tz} />
			</p>
		{/if}
		{#if tiles.length > 0}
			<dl class="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-3">
				{#each tiles as f (f.label)}
					<div class="flex flex-col gap-0.5 panel px-3.5 py-3">
						<dt class="eyebrow">{f.label}</dt>
						<dd class="text-base font-semibold wrap-anywhere nums">{f.value}</dd>
					</div>
				{/each}
			</dl>
		{/if}
		{#if rows.length > 0 || (area !== undefined && area.winterHtml !== '')}
			<dl class="flex flex-col divide-y divide-border/70 panel px-4 text-sm md:text-base">
				{#each rows as f (f.label)}
					<div class="flex flex-col gap-0.5 py-3 md:flex-row md:gap-4">
						<dt class="shrink-0 text-muted-foreground md:w-28">{f.label}</dt>
						<dd class="min-w-0 wrap-anywhere">
							<TzText text={f.value} offset={head?.tz ?? null} />
						</dd>
					</div>
				{/each}
				{#if area !== undefined && area.winterHtml !== ''}
					<div class="flex flex-col gap-0.5 py-3 md:flex-row md:gap-4">
						<dt class="shrink-0 text-muted-foreground md:w-28">Winter</dt>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- platform mdInline output: every text is escaped -->
						<dd class="min-w-0">{@html area.winterHtml}</dd>
					</div>
				{/if}
			</dl>
		{/if}
		{#if place !== undefined && map !== null}
			<div class="flex flex-wrap gap-2">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- external URLs, not app routes -->
				<Button
					variant="outline"
					class="h-11 xl:h-9"
					href={map}
					target="_blank"
					rel="noopener noreferrer"
					><MapPin data-icon="inline-start" />{place.amap === undefined
						? 'Open in Maps'
						: 'Open in Amap'}</Button
				>
				{#each place.booking.links as l (l.url)}
					<Button
						variant="outline"
						class="h-11 max-w-full xl:h-9"
						href={l.url}
						target="_blank"
						rel="noopener noreferrer"
						title={l.note}
						><ExternalLink data-icon="inline-start" /><span class="truncate">{l.label}</span
						></Button
					>
				{/each}
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		{/if}
		{#if loading}
			<div class="flex flex-col gap-4" aria-hidden="true">
				<Skeleton class="h-7 w-1/2" />
				<Skeleton class="h-4 w-full" />
				<Skeleton class="h-4 w-11/12" />
				<Skeleton class="h-4 w-3/4" />
				<Skeleton class="mt-2 h-40 w-full" />
			</div>
		{/if}
	</div>
</div>
