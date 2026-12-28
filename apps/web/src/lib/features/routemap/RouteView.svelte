<!--
	Trip > Map: the trip on one map, with a list of its countries and stops beside it. The itinerary's stays say
	which cities, in what order and when; the saved route plan only fills nights ahead that have no stay yet
	(trip-legs.ts). Past stops are filled, the one the traveler is at stands out, and what is ahead is lighter; on a
	timed train or plane the map shows it on its way.
	"Edit route" switches both to the plan alone, with the reorder, remove, add, nights and Reset controls, and says
	so. Each edit redraws at once and the whole list for that country is saved through write.ts after a 600 ms pause
	(RouteEditor). The guest sees everything with editing disabled.
	Layout: on a phone the map comes first with the zoom chips under it (thumb reach), then the countries; on the
	Fold's inner screen the chips sit above a map sized to the first screen and the countries follow in two columns;
	from xl the page fills the window, the map takes the room left of a list that scrolls on its own (two columns on
	the monitor).
-->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlaneIcon from '@lucide/svelte/icons/plane';
	import RouteIcon from '@lucide/svelte/icons/route';
	import { onDestroy, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import PlaceSheet from '#lib/components/shared/PlaceSheet.svelte';
	import type { SheetTarget } from '#lib/components/shared/PlaceSheet.types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import { cityKey, mapCities, stopCity } from '#lib/features/citymap/model.js';
	import { Now } from '#lib/features/trip/now.svelte.js';
	import { TripData } from '#lib/features/trip/trip-data.svelte.js';
	import { GUEST_MESSAGE } from '#lib/sync/write.js';
	import { cn } from '#lib/utils.js';
	import { RouteEditor } from './editor.svelte.ts';
	import LegCard from './LegCard.svelte';
	import RouteMap from './RouteMap.svelte';
	import TripCountry from './TripCountry.svelte';
	import { areaOf } from './cities.ts';
	import { rideShare, tripJourney, tripLegs, tripLongHaul } from './trip-legs.ts';
	import {
		WHOLE_TRIP,
		added,
		cityCard,
		eyebrow,
		fmtDate,
		fmtWeek,
		moved,
		removed,
		routeLegs,
		routeTotals,
		plural,
		withNights,
		type Leg,
		type LegStop,
		type MapView,
	} from './model.ts';
	import { onMap } from './view.ts';

	const app = getAppData();
	/** A separator that keeps its spaces at the start of an {#if} block (Svelte trims literal ones there). */
	const SEP = ' · ';
	const editor = new RouteEditor();
	const trip = new TripData(app);

	const now = new Now();

	let editing = $state(false);
	const edit = $derived(editing && !app.isGuest);

	// The plan, with any unsaved edits; and the trip, which reads the plan where the itinerary has no stay yet.
	const countries = $derived(editor.apply(app.route.countries));
	const journey = $derived(tripJourney(trip.legs, countries, app.content, now.ms));
	const stays = $derived(journey.stops.filter((s) => s.source === 'stay'));
	const planLegs = $derived(
		routeLegs(countries, (country, area) =>
			stays.some(
				(s) =>
					s.country === country &&
					(s.cities.includes(area) ||
						s.cities.some((c) => areaOf(app.content.areas, country, c)?.id === area)),
			),
		),
	);
	const legs: Leg[] = $derived(edit ? planLegs : tripLegs(journey, countries, app.content));
	const totals = $derived(routeTotals(legs));
	const moving = $derived.by(() => {
		const m = edit ? null : journey.moving;
		if (!m?.to) return null;
		return { to: m.to.id, share: rideShare(m.ride, now.ms), kind: m.ride.kind };
	});
	const slept = $derived(journey.stops.filter((s) => s.state === 'past' && s.nights !== 0).length);
	const ahead = $derived(journey.stops.filter((s) => s.state === 'ahead' && s.nights !== 0).length);
	const counts = $derived.by(() => {
		const cities = (n: number): string => plural(n, 'city', 'cities');
		if (journey.phase === 'after') return `${cities(slept)}, all done`;
		if (slept === 0) return ahead === 0 ? '' : `${cities(ahead)} ahead`;
		return `${cities(slept)} behind${ahead === 0 ? '' : `${SEP}${String(ahead)} ahead`}`;
	});
	const nameOf = (id: string): string =>
		legs.flatMap((l) => l.stops).find((s) => s.key === id)?.name ?? '';
	/** Where the traveler is, in the header line: "Now in Fenghuang", "On the train to Chongqing". */
	const whereabouts = $derived.by(() => {
		const { here, moving: m, place, next } = journey;
		if (m) {
			const by = {
				plane: 'plane',
				train: 'train',
				bus: 'bus',
				ferry: 'ferry',
				car: 'road',
				other: 'way',
			}[m.ride.kind];
			return `On the ${by} ${m.to ? `to ${nameOf(m.to.id)}` : 'home'}`;
		}
		if (here) return `Now in ${nameOf(here.id)}`;
		if (journey.phase === 'during' && place !== '' && next)
			return `In ${place}, on the way to ${nameOf(next.id)}`;
		return '';
	});

	let chosenView = $state<MapView>(WHOLE_TRIP);
	/** Bumped on every zoom request, so asking for the view already shown refits it (old zoomTo). */
	let zoomSeq = $state(0);
	/** A country view that no longer exists falls back to the whole trip. */
	const view = $derived(
		chosenView !== WHOLE_TRIP && legs.some((l) => l.c.id === chosenView) ? chosenView : WHOLE_TRIP,
	);
	let sel = $state<string | null>(null);
	let skipped = $state(false);
	let sheet = $state<SheetTarget | null>(null);
	const card = $derived(sel === null ? null : cityCard(legs, sel));

	// The city map of a stop or city (`country/area`): its place city (shanghai-weekend → shanghai), only when that
	// city has located cards or hubs, so no link leads to an empty map.
	const mapped = $derived(mapCities(app.content.places, app.content.hubs));
	function citymap(key: string): string | null {
		const [cid = '', id = ''] = key.split('/');
		const stop = legs.flatMap((l) => l.stops).find((s) => s.key === key);
		const area = stop?.area ?? id;
		const slept = stop?.source === 'stay' ? stop.cities[0] : undefined;
		if (slept !== undefined && mapped.has(cityKey(cid, slept)))
			return resolve('/(app)/trip/map/[country]/[city]', { country: cid, city: slept });
		const city = stopCity({ area, start: stop?.start ?? null, end: stop?.end ?? null }, cid, {
			areas: app.content.areas,
			mapped,
			legs: trip.legs,
		});
		return city === null
			? null
			: resolve('/(app)/trip/map/[country]/[city]', { country: cid, city });
	}

	let chipsEl = $state<HTMLElement | null>(null);
	let mapColEl = $state<HTMLElement | null>(null);
	let planEl = $state<HTMLElement | null>(null);

	const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const behavior = (): ScrollBehavior => (reduced() ? 'auto' : 'smooth');

	// The selected city left the route model (a reset, new content): close its card.
	$effect(() => {
		if (sel !== null && card === null) sel = null;
	});

	function zoomTo(next: MapView): void {
		const v = next !== WHOLE_TRIP && !legs.some((l) => l.c.id === next) ? WHOLE_TRIP : next;
		chosenView = v;
		zoomSeq++;
		void tick().then(() => {
			const chip = chipsEl?.querySelector<HTMLElement>(`[data-zoom="${v}"]`);
			if (chipsEl && chip)
				chipsEl.scrollTo({
					left: chip.offsetLeft - (chipsEl.clientWidth - chip.offsetWidth) / 2,
					behavior: behavior(),
				});
			// laptop and monitor: the map fills the screen and the plan pane scrolls to that country's card
			if (v !== WHOLE_TRIP && matchMedia('(min-width: 80rem) and (min-height: 50rem)').matches)
				planEl
					?.querySelector(`[data-country="${v}"]`)
					?.scrollIntoView({ block: 'nearest', behavior: behavior() });
		});
	}

	function showCountry(cid: string): void {
		closePop();
		zoomTo(cid);
	}

	function showCity(key: string): void {
		const [cid] = key.split('/');
		selectCity(key, { zoom: view !== cid, scroll: true });
	}

	function closePop(): void {
		sel = null;
	}

	function selectCity(key: string, opts: { zoom?: boolean; scroll?: boolean } = {}): void {
		sel = key;
		const [cid] = key.split('/');
		if (opts.zoom === true && cid !== undefined && view !== cid) zoomTo(cid);
		if (opts.scroll === true) mapColEl?.scrollIntoView({ block: 'nearest', behavior: behavior() });
	}

	// ---------------------------------------------------------------- edits

	const legOf = (cid: string) => countries.find((c) => c.id === cid);

	/** After an edit, focus `focus` inside the leg card (or `fallback`, else the leg's title), as the old rerenderLeg. */
	async function refocus(cid: string, focus?: string, fallback?: string): Promise<void> {
		if (focus === undefined && fallback === undefined) return;
		await tick();
		const root = planEl?.querySelector<HTMLElement>(`[data-leg="${cid}"]`);
		if (!root) return;
		const pick = (s: string | undefined): HTMLElement | null =>
			s === undefined ? null : root.querySelector<HTMLElement>(s);
		const el = pick(focus) ?? pick(fallback);
		if (el && !(el instanceof HTMLButtonElement && el.disabled)) el.focus({ preventScroll: true });
		else root.querySelector<HTMLElement>('[data-leg-title]')?.focus({ preventScroll: true });
	}

	function setNights(cid: string, i: number, n: number | null): boolean {
		const c = legOf(cid);
		if (!c) return false;
		const next = withNights(c.stops, i, n);
		if (next === null) return false;
		editor.edits.edit(c, next);
		return true;
	}

	function moveStop(cid: string, i: number, d: number): void {
		const c = legOf(cid);
		if (!c) return;
		const next = moved(c.stops, i, d);
		if (next === null) return;
		editor.edits.edit(c, next);
		const j = i + d;
		void refocus(
			cid,
			`[data-stop-i="${String(j)}"] [data-move="${String(d)}"]`,
			`[data-stop-i="${String(j)}"] [data-move="${String(-d)}"]`,
		);
	}

	function removeStop(cid: string, i: number): void {
		const c = legOf(cid);
		const gone = c?.stops[i];
		if (!c || gone === undefined) return;
		const next = removed(c.stops, i);
		if (next === null) return;
		editor.edits.edit(c, next);
		void refocus(
			cid,
			`[data-stop-i="${String(Math.min(i, next.length - 1))}"] [data-remove]`,
			'[data-add]',
		);
		toast(`${gone.name} is off the route`);
	}

	function addStop(cid: string, area: string): void {
		const c = legOf(cid);
		if (!c) return;
		const next = added(c, c.stops, area);
		if (next === null) return;
		editor.edits.edit(c, next);
		void refocus(cid, `[data-stop-i="${String(next.length - 1)}"] [data-nights-input]`);
	}

	function resetLeg(cid: string): void {
		const c = legOf(cid);
		if (c) void editor.edits.reset(c);
	}

	function toggleEdit(): void {
		if (app.isGuest) {
			toast.error(GUEST_MESSAGE);
			return;
		}
		editing = !editing;
		closePop();
		editor.edits.flush();
		// the plan can have other cities than the trip: fit them
		zoomTo(view);
	}

	function popAdd(key: string): void {
		const [cid, area] = key.split('/');
		if (cid !== undefined && area !== undefined) addStop(cid, area);
	}
	function popRemove(key: string): void {
		const [cid, area] = key.split('/');
		const c = cid === undefined ? undefined : legOf(cid);
		if (c && cid !== undefined)
			removeStop(
				cid,
				c.stops.findIndex((s) => s.area === area),
			);
	}

	// Leaving the page or the tab: save what is waiting now (old flushRouteSaves on pagehide and route change).
	$effect(() => {
		const flush = (): void => {
			editor.edits.flush();
		};
		window.addEventListener('pagehide', flush);
		return () => {
			window.removeEventListener('pagehide', flush);
		};
	});
	onDestroy(() => {
		editor.edits.flush();
	});

	function onKeydown(e: KeyboardEvent): void {
		if (e.key !== 'Escape' || sel === null || sheet !== null) return;
		const t = e.target;
		if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) return;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		e.preventDefault();
		closePop();
	}

	const lh = $derived(edit ? app.route.longHaul : tripLongHaul(app.route.longHaul, journey));
	/** Only what the map has on it. */
	const legend = $derived.by(() => {
		const has = (f: (s: LegStop) => boolean): boolean => legs.some((l) => l.stops.some(f));
		const off = (v: string): boolean =>
			legs.some((l) => l.others.some((x) => x.verdict === v && !x.slept && onMap(l, x, skipped)));
		return [
			...(edit
				? []
				: [
						...(has((s) => s.state === 'past')
							? [{ label: 'Been', r: 5.5, cls: 'legend-done' }]
							: []),
						...(has((s) => s.state === 'ahead' && s.source === 'stay')
							? [{ label: 'Ahead', r: 5.5, cls: 'legend-ahead' }]
							: []),
						...(has((s) => s.source === 'plan')
							? [{ label: 'Planned, no stay yet', r: 5.5, cls: 'legend-must' }]
							: []),
					]),
			...(off('must') ? [{ label: 'Must, not placed yet', r: 4, cls: 'legend-must' }] : []),
			...(off('maybe') ? [{ label: 'Maybe', r: 4, cls: 'legend-maybe' }] : []),
		];
	});
	const warnings = $derived(app.route.warnings);
</script>

<svelte:window onkeydown={onKeydown} />

<section class="route flex flex-col" data-route-view data-edit={edit ? '' : undefined}>
	<header class="mb-4 md:mb-5 3xl:mb-6">
		<p class="mb-1 eyebrow nums" data-route-eyebrow>{eyebrow(legs)}</p>
		<div class="flex flex-wrap items-center gap-x-5 gap-y-2">
			<h1
				class="mr-auto font-serif text-3xl leading-none font-semibold tracking-tight md:text-4xl 3xl:text-5xl"
			>
				Route
			</h1>
			<p
				class="order-3 basis-full text-sm text-muted-foreground md:text-base xl:order-2 xl:basis-auto"
				data-route-sum
				aria-live="polite"
			>
				{#if trip.loading}
					&nbsp;
				{:else if !edit}
					{#if whereabouts !== ''}<b
							class="font-serif text-lg font-semibold text-cat md:text-xl"
							data-route-now>{whereabouts}</b
						>{/if}{whereabouts !== '' && counts !== '' ? SEP : ''}{counts}
				{:else}
					<b class="font-serif text-lg font-semibold text-foreground nums md:text-xl"
						>{totals.placed}</b
					>
					{totals.placed === 1 ? 'stop' : 'stops'} in order{#if totals.unplaced}{SEP}<b
							class="font-serif text-lg font-semibold text-cat nums md:text-xl">{totals.unplaced}</b
						>
						must {totals.unplaced === 1 ? 'city' : 'cities'} not placed{/if}
				{/if}
			</p>
			<Button
				variant={edit ? 'default' : 'outline'}
				size="lg"
				class="order-2 shrink-0 xl:order-3 pointer-coarse:h-11"
				aria-pressed={edit}
				disabled={app.isGuest}
				title={app.isGuest ? GUEST_MESSAGE : undefined}
				onclick={toggleEdit}
				data-edit-route
			>
				{#if edit}<CheckIcon />Done editing{:else}<PencilIcon />Edit route{/if}
			</Button>
		</div>
	</header>

	{#if trip.loading}
		<div class="flex flex-col gap-3" aria-busy="true" aria-label="Loading the trip">
			<Skeleton class="h-11 w-full" />
			<Skeleton class="h-128 w-full" />
		</div>
	{:else if legs.length === 0}
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>No legs yet</Empty.Title>
				<Empty.Description>
					The itinerary has no stays and the trip has no countries in config/trip.yaml, so there is
					no route to draw.
				</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{:else}
		{#if trip.error && !edit}
			<Alert.Root variant="destructive" class="mb-4">
				<Alert.Title>The itinerary isn’t answering</Alert.Title>
				<Alert.Description>This is the saved plan, not the trip as booked.</Alert.Description>
			</Alert.Root>
		{/if}
		<div class="route-body flex flex-col gap-6 xl:flex-row xl:gap-6 3xl:gap-8">
			<div class="flex min-w-0 scroll-mt-4 flex-col gap-3 xl:flex-1" bind:this={mapColEl}>
				<nav
					aria-label="Zoom the map"
					class="chips order-2 -mx-4 no-scrollbar flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-0.5 md:order-1 md:mx-0 md:scroll-px-0 md:px-0"
					bind:this={chipsEl}
					data-route-chips
				>
					<button
						type="button"
						data-zoom={WHOLE_TRIP}
						aria-pressed={view === WHOLE_TRIP}
						class={cn(
							'chip shrink-0 snap-start px-4 text-sm font-semibold',
							view === WHOLE_TRIP && 'is-on',
						)}
						onclick={() => {
							closePop();
							zoomTo(WHOLE_TRIP);
						}}><RouteIcon class="size-4" />Whole trip</button
					>
					{#each legs as l (l.id)}
						{@const c = l.c}
						{@const on = view === c.id}
						<button
							type="button"
							data-zoom={c.id}
							aria-pressed={on}
							class={cn('chip shrink-0 snap-start gap-2.5 pr-4 pl-1.5', on && 'is-on')}
							onclick={() => {
								closePop();
								zoomTo(c.id);
							}}
						>
							<span
								class={cn(
									'grid size-8 place-items-center rounded-full bg-cat/12 font-serif text-sm font-semibold text-cat nums',
									on && 'bg-background/15 text-background',
								)}>{l.n}</span
							>
							<span class="grid text-left">
								<b class="text-sm leading-tight font-semibold whitespace-nowrap"
									>{c.flag}
									{c.name}</b
								>
								<small
									class={cn(
										'text-xs leading-tight whitespace-nowrap text-muted-foreground nums',
										on && 'text-background/70',
									)}
									>{fmtDate(l.from)}{l.nights > 0
										? ` – ${fmtDate(l.to)} · ${String(l.nights)}n`
										: ''}</small
								>
							</span>
						</button>
					{/each}
				</nav>

				<div class="route-map-wrap order-1 flex flex-col md:order-2">
					<RouteMap
						{legs}
						longHaul={lh}
						{moving}
						frames={app.route.frames}
						{view}
						{zoomSeq}
						{skipped}
						{sel}
						{card}
						{edit}
						onselect={(key: string) => {
							selectCity(key);
						}}
						onzoom={(v: MapView) => {
							closePop();
							zoomTo(v);
						}}
						onclose={closePop}
						onadd={popAdd}
						onremove={popRemove}
						onopenarea={(area: string) => {
							sheet = { kind: 'area', id: area };
						}}
						{citymap}
					/>
				</div>

				<ul
					class="order-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground md:text-sm"
					data-route-legend
				>
					<li class="inline-flex items-center gap-1.5">
						<svg viewBox="0 0 28 10" class="h-2.5 w-7 overflow-visible" aria-hidden="true"
							><path d="M2 5h24" class="legend-land" /></svg
						>Overland
					</li>
					<li class="inline-flex items-center gap-1.5">
						<svg viewBox="0 0 28 10" class="h-2.5 w-7 overflow-visible" aria-hidden="true"
							><path d="M2 5h24" class="legend-hop" /></svg
						>Flight
					</li>
					{#each legend as x (x.label)}
						<li class="inline-flex items-center gap-1.5">
							<svg viewBox="0 0 16 16" class="size-4 overflow-visible" aria-hidden="true"
								><circle cx="8" cy="8" r={x.r} class={x.cls} /></svg
							>{x.label}
						</li>
					{/each}
					<li class="ml-auto">
						<label
							class="inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full px-1 font-medium text-foreground pointer-coarse:min-h-11"
						>
							<input
								type="checkbox"
								class="size-4 accent-cat"
								bind:checked={skipped}
								data-show-skipped
							/>
							Show other cities
						</label>
					</li>
				</ul>
			</div>

			<div class="route-plan min-w-0 xl:w-100 3xl:w-208" bind:this={planEl} data-route-plan>
				{#if edit}
					<p
						class="mb-3 flex items-start gap-2 rounded-xl bg-cat/10 px-3.5 py-2.5 text-sm text-foreground"
						data-edit-hint
					>
						<PencilIcon class="mt-0.5 size-4 shrink-0 text-cat" />
						<span
							>You are editing the plan, not the itinerary. The map follows the stays in the <a
								href={resolve('/(app)/trip/itinerary')}
								class="font-medium text-cat underline underline-offset-2">Itinerary</a
							>; this plan only fills the nights ahead that have no stay yet. Changes save as you
							make them, and Reset puts a country back to the agreed plan.</span
						>
					</p>
				{/if}
				<div class={cn('gap-4 xl:columns-1 3xl:columns-2', !edit && 'md:columns-2')}>
					{#if edit}
						{#each planLegs as l (l.id)}
							<div class="mb-4 break-inside-avoid" data-country={l.c.id}>
								<LegCard
									leg={l}
									on={view === l.c.id}
									onzoom={showCountry}
									oncity={showCity}
									onnights={setNights}
									onmove={moveStop}
									onremove={removeStop}
									onadd={addStop}
									onreset={resetLeg}
								/>
							</div>
						{/each}
					{:else}
						{#each legs as l (l.id)}
							<div class="mb-4 break-inside-avoid" data-country={l.c.id}>
								<TripCountry
									leg={l}
									on={view === l.c.id}
									onzoom={showCountry}
									oncity={showCity}
									{citymap}
								/>
							</div>
						{/each}
					{/if}
				</div>
				{#if lh !== null || warnings.length > 0}
					<div
						class="grid gap-2 px-1 pb-1 text-xs/relaxed text-muted-foreground md:text-sm/relaxed"
					>
						{#if lh}
							<p class="flex items-start gap-2" data-route-fine>
								<PlaneIcon class="mt-0.5 size-3.5 shrink-0 text-note md:mt-1" />
								<span
									>Flights: in from {lh.in.from} (lands {fmtWeek(lh.in.date)}) and home to {lh.out
										.to} around
									{fmtWeek(lh.out.date)}{lh.out.booked ? '' : ' (not booked)'}. {edit
										? 'Lines join stops in the order you set.'
										: 'Cities, order and dates come from the stays in the itinerary.'}</span
								>
							</p>
						{/if}
						{#if warnings.length > 0}
							<p class="text-warn" data-route-warnings>
								{#each warnings as w, i (i)}{#if i > 0}<br />{/if}{w}{/each}
							</p>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</section>

<PlaceSheet
	target={sheet}
	onclose={() => {
		sheet = null;
	}}
/>

<style>
	/* Zoom chips: pills with the leg number in a disc; the one on the map is filled with ink. */
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		border-radius: 999px;
		border: 1px solid color-mix(in oklch, var(--line) 80%, transparent);
		background: var(--card);
		box-shadow: var(--elev-0);
		transition:
			background-color 0.2s var(--ease-soft),
			border-color 0.2s var(--ease-soft),
			color 0.2s var(--ease-soft);
	}
	@media (hover: hover) {
		.chip:hover {
			border-color: color-mix(in oklch, var(--cat) 40%, var(--line));
		}
	}
	/* the chip row fades out at the right edge where it scrolls (Fold inner screen and laptop) */
	@media (min-width: 44rem) {
		.chips {
			mask-image: linear-gradient(to right, black calc(100% - 2.5rem), transparent);
			padding-right: 2.5rem;
		}
	}
	.chip:focus-visible {
		outline: 2px solid var(--note);
		outline-offset: 2px;
	}
	.chip.is-on {
		background: var(--foreground);
		border-color: var(--foreground);
		color: var(--background);
	}

	/*
	 * Laptop and monitor (and a window tall enough for it): the page is exactly one window high. The map takes what
	 * the head leaves; the plan pane scrolls by itself. 9.5rem / 10rem is the shell's padding and the Trip sub-tabs.
	 */
	@media (min-width: 80rem) and (min-height: 50rem) {
		.route {
			height: calc(100svh - 9.5rem);
		}
		.route-body {
			flex: 1;
			min-height: 0;
		}
		.route-map-wrap {
			flex: 1;
			min-height: 0;
		}
		.route-plan {
			overflow-y: auto;
			overscroll-behavior: contain;
			scrollbar-width: thin;
			scrollbar-color: color-mix(in oklch, var(--ink-3) 35%, transparent) transparent;
			margin-right: -0.5rem;
			padding-right: 0.5rem;
			padding-bottom: 1.5rem;
			mask-image: linear-gradient(to bottom, black calc(100% - 1.5rem), transparent);
		}
	}
	@media (min-width: 120rem) and (min-height: 50rem) {
		.route {
			height: calc(100svh - 10rem);
		}
	}

	.legend-land {
		fill: none;
		stroke: var(--cat);
		stroke-width: 3.5;
		stroke-linecap: round;
	}
	.legend-hop {
		fill: none;
		stroke: var(--cat);
		stroke-width: 2.6;
		stroke-dasharray: 8 6;
		stroke-linecap: round;
	}
	.legend-must {
		fill: var(--surface);
		stroke: var(--cat);
		stroke-width: 2.2;
		stroke-dasharray: 3 2.2;
	}
	.legend-done {
		fill: var(--cat);
	}
	.legend-ahead {
		fill: var(--surface);
		stroke: color-mix(in oklab, var(--cat) 70%, var(--surface));
		stroke-width: 2.2;
	}
	.legend-maybe {
		fill: color-mix(in oklab, var(--ink-3) 70%, var(--surface));
		stroke: var(--surface);
		stroke-width: 1.5;
	}
</style>
