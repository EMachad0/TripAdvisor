<!--
	Today (old game/public/trip.js viewToday): the trip day and where you sleep, the clocks of where you are and São
	Paulo, the day's status, today's moves and the next one (flight, train or bus), dated cards on today or ending soon, the next events
	you could go to, the Musts still to do here, open tasks and the latest answers. "Look at another day" opens
	/today/<date> (a link you can keep); "Back to today" returns to /.
	"Today" is the date where the traveler is (tripClock), so a phone still on São Paulo time shows the right day; the
	place changes when the day's flight or train arrives, not at midnight.
	A travel day (a checkout, or a new bed) leads with the day in order: leave, the moves, the next bed. What is done
	drops to "Earlier today"; once the traveler has arrived the page is an ordinary day again.
	The guest sees everything; the ticks are disabled and the edit buttons hidden.
-->
<script lang="ts">
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
	import BedDoubleIcon from '@lucide/svelte/icons/bed-double';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import HourglassIcon from '@lucide/svelte/icons/hourglass';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import MapPinnedIcon from '@lucide/svelte/icons/map-pinned';
	import MessageCircleQuestionIcon from '@lucide/svelte/icons/message-circle-question-mark';
	import PlaneIcon from '@lucide/svelte/icons/plane';
	import RouteIcon from '@lucide/svelte/icons/route';
	import StarIcon from '@lucide/svelte/icons/star';
	import TrainFrontIcon from '@lucide/svelte/icons/train-front';
	import {
		addDays,
		dayKey,
		offsetOn,
		stayName,
		stepsOf,
		taskDates,
		tripClock,
	} from '@atr/shared/trip';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PlaceRow from '#lib/components/shared/PlaceRow.svelte';
	import PlaceSheet from '#lib/components/shared/PlaceSheet.svelte';
	import type { SheetTarget } from '#lib/components/shared/PlaceSheet.types.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import { verdictsOf } from '#lib/features/cards/index.js';
	import Chip from '#lib/features/money/Chip.svelte';
	import CheckRow from '#lib/features/prep/CheckRow.svelte';
	import { toggleTaskFields, whenOf } from '#lib/features/prep/model.js';
	import { setVisited } from '#lib/features/trip/actions.js';
	import DayStatus from '#lib/features/trip/components/DayStatus.svelte';
	import LegCard from '#lib/features/trip/components/LegCard.svelte';
	import TransferPlan from '#lib/features/trip/components/TransferPlan.svelte';
	import TripForm from '#lib/features/trip/components/TripForm.svelte';
	import TripSheet from '#lib/features/trip/components/TripSheet.svelte';
	import type { FormTarget } from '#lib/features/trip/forms.js';
	import { legHref } from '#lib/features/trip/links.js';
	import { countryName, fmtDay, or, plural } from '#lib/features/trip/format.js';
	import { Now } from '#lib/features/trip/now.svelte.js';
	import { TripData } from '#lib/features/trip/trip-data.svelte.js';
	import type { TripLeg } from '#lib/features/trip/types.js';
	import { write } from '#lib/sync/write.js';
	import { cn } from '#lib/utils.js';
	import AnswerRow from './AnswerRow.svelte';
	import BookAhead from './BookAhead.svelte';
	import {
		bookingList,
		bookingRows,
		bookingTarget,
		skippedCityIds,
		type BookItem,
	} from './booking.ts';
	import Block from './Block.svelte';
	import CardLink from './CardLink.svelte';
	import DayPlan from './DayPlan.svelte';
	import TodayHero from './TodayHero.svelte';
	import {
		cityCards,
		clocks,
		countdown,
		elsewhere,
		firstLine,
		flightLine,
		head,
		kindLabel,
		modelFor,
		moveTitle,
		pinnedClock,
		todayPlaces,
		stepLines,
		todayTasks,
		upcomingWhen,
		type TodayTask,
	} from './model.ts';

	interface Props {
		/** The day in the URL (/today/<date>), already checked; null: the real today. */
		day: string | null;
	}

	let { day }: Props = $props();

	const app = getAppData();
	const trip = new TripData(app);
	const countries = $derived(app.content.countries);
	const canEdit = $derived(!app.isGuest);

	// The clock ticks every 30 s, so the clocks row, the countdown, the place and the day roll over on their own.
	const now = new Now();
	const ms = $derived(now.ms);

	const legs = $derived(trip.legs);
	const real = $derived(tripClock(legs, ms));
	const pinned = $derived(day !== null && day !== real.today);
	const clock = $derived(day !== null && pinned ? pinnedClock(legs, day) : real);
	const places = $derived(
		todayPlaces(
			app.content.places,
			verdictsOf(app.feedback).place,
			app.feedback?.notes.place ?? {},
			app.feedback?.ratings ?? {},
		),
	);
	const tasks = $derived(todayTasks(trip.col('tasks')));
	const visited = $derived(new Set(trip.col('visited').map((v) => v.id)));
	const m = $derived(
		modelFor({ legs, places, tasks, days: trip.days, visited: trip.col('visited') }, clock),
	);
	const h = $derived(head(m, !pinned, countries, legs));
	// What is left to book, from the real today (a picked day does not move the deadlines). Booked comes from the
	// legs and Skip from the live calls, so recording a booking or changing a call updates the list by itself.
	const skippedCities = $derived(skippedCityIds(verdictsOf(app.feedback).area));
	const toBook = $derived(
		m.phase === 'before' || m.phase === 'during'
			? bookingRows(
					bookingList({ legs, places, today: real.today, visited, skippedCities }),
					real.today,
				)
			: [],
	);
	const dueBooks = $derived(toBook.filter((x) => x.tone !== 'later').length);
	const zones = $derived(clocks(m, ms, countries));
	const k = $derived(m.today);
	/** Still to leave or to arrive: the day in order leads the page. */
	const travel = $derived(m.steps.some((s) => s.kind !== 'move' && s.state !== 'done'));
	const done = $derived(
		m.steps.flatMap((s) =>
			s.state === 'done' && s.kind !== 'bed' && (travel || s.leg !== m.stay) ? [s.leg] : [],
		),
	);
	const moves = $derived(m.moves.filter((l) => l !== m.move && !done.includes(l)));
	type Group =
		| { kind: 'leave' | 'bed'; key: string; leg: TripLeg; day: string }
		| { kind: 'moves'; key: string; legs: TripLeg[] };
	/** What is ahead on a travel day, in order, with moves that follow each other in one block. */
	const ahead = $derived.by(() => {
		const out: Group[] = [];
		for (const s of travel ? m.steps : []) {
			const key = `${s.kind}-${s.leg.id}`;
			const last = out.at(-1);
			if (s.state === 'done') continue;
			if (s.kind !== 'move') out.push({ kind: s.kind, key, leg: s.leg, day: s.day });
			else if (last?.kind === 'moves') last.legs.push(s.leg);
			else out.push({ kind: 'moves', key, legs: [s.leg] });
		}
		return out;
	});
	const moveInPlan = $derived(
		ahead.some((g) => g.kind === 'moves' && g.legs.some((l) => l === m.move)),
	);
	const bedTitle = (leg: TripLeg, day: string): string =>
		dayKey(leg.start) === dayKey(leg.end ?? leg.start)
			? `Then: ${stayName(leg)}`
			: day === k
				? `${pinned ? 'That night' : 'Tonight'}: ${stayName(leg)}`
				: `Next bed: ${stayName(leg)}, ${fmtDay(day)}`;
	// The next flight, train or bus leads the page before the trip, and during it from the day before it leaves.
	const moveFirst = $derived(
		m.move !== null && (m.phase !== 'during' || dayKey(m.move.start) <= addDays(k, 1)),
	);
	/** The next flight, when a train or bus comes first and no card on the page is already about it. */
	const laterFlight = $derived(
		m.flight === m.move || m.moves.some((l) => l === m.flight) ? null : m.flight,
	);
	const happening = $derived([...m.onlyToday, ...m.endingSoon]);
	const here = $derived(cityCards(places, m.cities));
	const stayLabel = $derived([...new Set(m.stays.map((x) => stayName(x)))].join(' and '));
	/** A night shift starts in the evening, so it is told in the clock of the night's stay. */
	const nightCountry = $derived((m.tonight ?? m.stay)?.country ?? m.country ?? undefined);
	const answers = $derived(app.content.answers);
	const hasBook = $derived(m.phase === 'before' || m.phase === 'during');
	// The places group (dated cards, Musts) shows during the trip, or before it when something dated is ahead.
	const hasPlaces = $derived(m.phase === 'during' || m.upcoming.length > 0);

	const placesHref = $derived(resolve('/(app)/places/[cities]', { cities: m.cities.join('+') }));
	const answersHref = resolve('/(app)/places/answers');
	const answerHref = (id: string): string => resolve('/(app)/places/answers/[id]', { id });

	let form: FormTarget | null = $state(null);
	let detailId: string | null = $state(null);
	let sheet: SheetTarget | null = $state(null);
	const detail = $derived(detailId === null ? null : (legs.find((l) => l.id === detailId) ?? null));
	let busyTask: string | null = $state(null);

	const onedit = $derived(
		canEdit
			? (id: string) => {
					detailId = null;
					form = { col: 'legs', id };
				}
			: undefined,
	);
	const ondetail = (id: string): void => {
		detailId = id;
	};
	const openPlace = (id: string): void => {
		sheet = { kind: 'place', id };
	};
	const toggleVisited = (id: string, next: boolean): void => {
		void setVisited(id, next);
	};

	async function toggleTask(x: TodayTask): Promise<void> {
		if (busyTask !== null) return;
		busyTask = x.id;
		await write('trip.write', {
			col: 'tasks',
			op: 'update',
			id: x.id,
			data: toggleTaskFields(x.status),
		});
		busyTask = null;
	}

	/** Record a booking: the leg form of the row's leg (or a new leg for a card), with Status set to Booked. */
	function recordBooking(item: BookItem): void {
		const place = places.find((p) => p.id === item.placeId) ?? null;
		const target = bookingTarget(item, place, real.today);
		form = { col: 'legs', id: target.id, preset: target.preset };
	}

	function pickDay(value: string): void {
		if (value === '' || value === real.today) void goto(resolve('/(app)'), { reset: false });
		else void goto(resolve('/(app)/today/[[date]]', { date: value }), { reset: false });
	}
</script>

<svelte:head><title>Today · Asia Trip Ranker</title></svelte:head>

{#snippet emptyNote(text: string)}
	<p
		class="flex items-center gap-2.5 rounded-2xl border border-dashed border-border px-4 py-3.5 text-sm text-ink-3"
	>
		<CircleDashedIcon class="size-4 shrink-0" aria-hidden="true" />
		{text}
	</p>
{/snippet}

<section class="page-wide flex flex-col gap-8 md:gap-10" data-testid="today" data-day={k}>
	{#if trip.loading}
		<div class="flex flex-col gap-8" aria-busy="true" aria-label="Loading today">
			<div class="flex flex-col gap-3">
				<Skeleton class="h-4 w-40" />
				<Skeleton class="h-10 w-72 max-w-full" />
				<Skeleton class="h-4 w-96 max-w-full" />
			</div>
			<div class="grid gap-8 md:grid-cols-2 3xl:grid-cols-3">
				<Skeleton class="h-64" />
				<Skeleton class="h-64" />
				<Skeleton class="hidden h-64 3xl:block" />
			</div>
		</div>
	{:else if trip.error}
		<h1 class="font-serif text-3xl font-semibold tracking-tight md:text-4xl">Today</h1>
		<Alert.Root variant="destructive">
			<Alert.Title>The trip data isn’t answering</Alert.Title>
			<Alert.Description>{trip.error.message}</Alert.Description>
		</Alert.Root>
	{:else}
		<TodayHero
			head={h}
			{pinned}
			day={k}
			srPrefix={pinned ? `${fmtDay(k)}: ` : 'Today: '}
			{zones}
			progress={m.phase === 'during' && m.span && m.dayNumber !== null
				? { n: m.dayNumber, days: m.span.days, first: m.span.first, last: m.span.last }
				: null}
			todayHref={resolve('/(app)')}
			onpick={pickDay}
		/>

		{#if m.phase === 'none' && m.tasksTotal === 0}
			<div class="rounded-2xl border border-dashed border-border">
				<Empty.Root>
					<Empty.Header>
						<Empty.Title>No trip dates yet</Empty.Title>
						<Empty.Description
							>Add a flight or a stay in the Itinerary to fill this page.</Empty.Description
						>
					</Empty.Header>
				</Empty.Root>
			</div>
		{/if}

		<!--
			Five groups: now (next move, where you are, today's moves; on a travel day the day in order), to do, book ahead, places (dated cards and
			the Musts here) and the latest answers. The next move leads before the trip and from the day before it
			leaves; on other trip days where you are leads.
			Phone: one column (now, places, book ahead, to do, answers). Fold: the same, to do and answers side by side.
			MacBook: two columns, now, to do and answers beside book ahead and places. Monitor: three (now and to do,
			book ahead, places and answers). The second grid row takes the slack (rows-top), so a tall column never
			pushes a gap into its neighbour.
		-->
		{#snippet flightAfter()}
			{#if laterFlight}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- legHref resolves the route -->
				<a
					href={legHref(laterFlight.id)}
					class="flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-soft hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					data-testid="later-flight"
				>
					<PlaneIcon class="size-4 shrink-0 text-cat" aria-hidden="true" />
					<span class="min-w-0 nums"
						><b class="font-semibold text-foreground">Next flight</b>
						{flightLine(laterFlight)} · {countdown(laterFlight, legs, clock, pinned, ms)}</span
					>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
		{/snippet}

		{#snippet nextMove()}
			<Block
				title={m.move ? moveTitle(m.move) : 'Next move'}
				testid="next-move"
				icon={!m.move || m.move.type === 'flight' ? PlaneIcon : TrainFrontIcon}
			>
				{#if m.move}
					<div class="flex flex-col gap-1.5">
						<LegCard
							leg={m.move}
							{legs}
							{countries}
							{places}
							countdown={countdown(m.move, legs, clock, pinned, ms)}
							{onedit}
							{ondetail}
						/>
						{@render flightAfter()}
					</div>
				{:else}
					<div class="rounded-2xl border border-dashed border-border px-4 py-4 text-sm">
						<b class="block font-semibold">No flight, train or bus ahead</b>
						<span class="text-ink-3">Every one in the itinerary has left.</span>
					</div>
				{/if}
			</Block>
		{/snippet}

		{#snippet moveCards(
			title: string,
			testid: string,
			icon: typeof RouteIcon,
			xs: readonly TripLeg[],
		)}
			<Block {title} {testid} {icon}>
				<div class="flex flex-col gap-3">
					{#each xs as l (l.id)}
						<LegCard
							leg={l}
							{legs}
							{countries}
							{places}
							now={l === m.underway}
							countdown={l === m.move ? countdown(l, legs, clock, pinned, ms) : undefined}
							{onedit}
							{ondetail}
						/>
					{/each}
				</div>
			</Block>
		{/snippet}

		<div
			class="grid gap-x-8 gap-y-10 md:grid-cols-2 md:items-start xl:rows-top xl:gap-x-10 3xl:grid-cols-3 3xl:gap-x-12"
		>
			<div
				class="contents xl:col-start-1 xl:row-start-1 xl:flex xl:min-w-0 xl:flex-col xl:gap-10 3xl:row-span-2"
			>
				<div class="order-1 flex min-w-0 flex-col gap-10 md:col-span-2 xl:order-none">
					{#if travel}
						<Block
							title={pinned ? 'That day, in order' : 'Today, in order'}
							testid="day-plan"
							icon={RouteIcon}
						>
							<DayStatus day={m.day} country={nightCountry} fallbackOffset={offsetOn(legs, k)} />
							<DayPlan steps={stepLines(m, legs)} />
						</Block>
						{#each ahead as g (g.key)}
							{#if g.kind === 'moves'}
								{@render moveCards(
									`${pinned ? 'That day' : 'Today'}: moves`,
									'moves',
									RouteIcon,
									g.legs,
								)}
							{:else if g.kind === 'leave'}
								<Block title={`Leave ${stayName(g.leg)}`} testid="leave" icon={LogOutIcon}>
									<LegCard
										leg={g.leg}
										{legs}
										{countries}
										{places}
										now={!pinned && g.leg === m.stay}
										{onedit}
										{ondetail}
									/>
								</Block>
							{:else}
								<Block title={bedTitle(g.leg, g.day)} testid="tonight" icon={BedDoubleIcon}>
									<LegCard leg={g.leg} {legs} {countries} {places} {onedit} {ondetail} />
								</Block>
							{/if}
						{/each}
						{#if done.length > 0}
							{@render moveCards('Earlier today', 'earlier', CircleCheckIcon, done)}
						{/if}
						{#if moveInPlan}{@render flightAfter()}{:else}{@render nextMove()}{/if}
					{:else}
						{#if moveFirst}{@render nextMove()}{/if}
						{#if m.stay}
							<Block title="Where you are" testid="where" icon={MapPinnedIcon}>
								<DayStatus day={m.day} country={nightCountry} fallbackOffset={offsetOn(legs, k)} />
								<LegCard
									leg={m.stay}
									{legs}
									{countries}
									{places}
									now={!pinned}
									{onedit}
									{ondetail}
								/>
							</Block>
						{:else if m.day}
							<Block title={pinned ? fmtDay(k) : 'Today'} testid="where" icon={MapPinnedIcon}>
								<div class="panel px-4 py-4">
									<DayStatus
										day={m.day}
										country={nightCountry}
										fallbackOffset={offsetOn(legs, k)}
									/>
								</div>
							</Block>
						{/if}
						{#if moves.length > 0}
							{@render moveCards(
								`${pinned ? 'That day' : 'Today'}: moves`,
								'moves',
								RouteIcon,
								moves,
							)}
						{/if}
						{#if done.length > 0}
							{@render moveCards('Earlier today', 'earlier', CircleCheckIcon, done)}
						{/if}
						{#if !moveFirst}{@render nextMove()}{/if}
					{/if}
				</div>

				{#if m.tasksTotal > 0}
					<div class={cn('order-4 min-w-0 xl:order-none', answers.length === 0 && 'md:col-span-2')}>
						<Block
							title="To do"
							small={`${String(m.tasks.length)} open of ${String(m.tasksTotal)}`}
							testid="tasks"
							icon={ListChecksIcon}
						>
							{#if m.tasks.length > 0}
								<div class="flex flex-col panel p-1.5">
									<ul class="flex flex-col divide-y divide-border/70" aria-label="Open tasks">
										{#each m.tasks.slice(0, 5) as x (x.id)}
											{@const steps = stepsOf(tasks, x.id)}
											{@const when = whenOf(taskDates(x, steps), m.today)}
											<CheckRow
												titleTicks={false}
												locked={steps.length > 0}
												id={x.id}
												title={x.title}
												note={firstLine(x.note)}
												checked={x.status === 'done'}
												indeterminate={x.status === 'doing'}
												checkLabel={`Mark done: ${x.title}`}
												{canEdit}
												busy={busyTask === x.id}
												ontoggle={() => void toggleTask(x)}
												onedit={() => (form = { col: 'tasks', id: x.id })}
											>
												{#snippet extra()}
													{#if when !== null}
														<span
															class={cn(
																'text-xs font-medium nums',
																when.tone === 'late' && 'text-destructive',
																when.tone === 'soon' && 'text-amber',
																when.tone === 'open' && 'text-ink-2',
																when.tone === 'wait' && 'text-muted-foreground',
															)}
															data-testid="when">{when.label}</span
														>
													{/if}
													{#if steps.length > 0}
														<span class="text-xs text-muted-foreground nums"
															>{steps.filter((s) => s.status === 'done').length} of {steps.length} steps</span
														>
													{/if}
													{#if x.status === 'doing' && steps.length === 0}<Chip tone="planned"
															>In progress</Chip
														>{/if}
												{/snippet}
											</CheckRow>
										{/each}
									</ul>
									<div class="mt-1 border-t border-border/70 pt-1">
										<CardLink href={resolve('/(app)/prep/todo')}
											>{#if m.tasks.length > 5}<b class="font-semibold text-foreground"
													>{m.tasks.length - 5} more</b
												> to do{:else}The whole list{/if}</CardLink
										>
									</div>
								</div>
							{:else}
								{@render emptyNote('Everything is ticked.')}
							{/if}
						</Block>
					</div>
				{/if}
			</div>

			{#if hasBook || hasPlaces}
				<div
					class="contents xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:flex xl:min-w-0 xl:flex-col xl:gap-10 3xl:contents"
				>
					{#if hasBook}
						<div
							class="order-3 min-w-0 md:col-span-2 xl:order-none 3xl:col-span-1 3xl:col-start-2 3xl:row-span-2 3xl:row-start-1"
						>
							<Block
								title="Book ahead"
								small={dueBooks > 0 ? `${String(dueBooks)} to book now` : undefined}
								testid="book-ahead"
								icon={CalendarClockIcon}
							>
								<BookAhead
									items={toBook}
									{canEdit}
									onopenleg={(id: string) => {
										// eslint-disable-next-line svelte/no-navigation-without-resolve -- legHref resolves the route
										void goto(legHref(id));
									}}
									onopenplace={openPlace}
									onbook={canEdit ? recordBooking : undefined}
								/>
							</Block>
						</div>
					{/if}

					{#if hasPlaces}
						<div
							class={cn(
								'order-2 flex min-w-0 flex-col gap-10 md:col-span-2 xl:order-none 3xl:col-span-1 3xl:row-start-1',
								hasBook ? '3xl:col-start-3' : '3xl:col-start-2',
								answers.length === 0 && '3xl:row-span-2',
							)}
						>
							{#if m.phase === 'during'}
								<Block title="Only today, or ending soon" testid="only-today" icon={HourglassIcon}>
									{#if happening.length > 0}
										<ul class="flex flex-col gap-0.5 panel p-1.5">
											{#each happening as x, i (x.place.id)}
												<PlaceRow
													eager={i < 6}
													place={x.place}
													visited={visited.has(x.place.id)}
													verdict={x.place.verdict}
													note={x.place.note}
													onopen={openPlace}
													ontogglevisited={toggleVisited}
												>
													{#snippet when()}
														<b class="font-semibold text-seal">{kindLabel(x)}</b>{elsewhere(x)}
													{/snippet}
												</PlaceRow>
											{/each}
										</ul>
									{:else}
										{@render emptyNote(
											`Nothing with a date falls on ${pinned ? fmtDay(k) : 'today'} in ${or(
												countryName(m.country, countries),
												'this stop',
											)}.`,
										)}
									{/if}
								</Block>
							{/if}

							{#if m.upcoming.length > 0}
								<Block
									title="Next events you could go to"
									testid="upcoming"
									icon={CalendarDaysIcon}
								>
									<ul class="flex flex-col gap-0.5 panel p-1.5">
										{#each m.upcoming as u (u.place.id)}
											{@const w = upcomingWhen(u, k)}
											<PlaceRow
												place={u.place}
												visited={visited.has(u.place.id)}
												verdict={u.place.verdict}
												note={u.place.note}
												onopen={openPlace}
											>
												{#snippet when()}
													<b class="font-semibold text-seal">{w.date}</b>{w.rest}
												{/snippet}
											</PlaceRow>
										{/each}
									</ul>
									<p class="max-w-prose px-1 text-xs leading-relaxed text-ink-3">
										Dated cards in a city you sleep in, or a day trip from it, on the days you are
										there. Skipped cards and whole-season dates are left out.
										<a
											class="rounded-sm font-medium text-cat underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											href={resolve('/(app)/trip/calendar/[[date]]', {})}>Calendar →</a
										>
									</p>
								</Block>
							{/if}

							{#if m.phase === 'during' && m.cities.length > 0}
								<Block title={`Still to do in ${stayLabel}`} testid="musts" icon={StarIcon}>
									<div class="flex flex-col panel p-1.5">
										{#if m.musts.length > 0}
											<ul class="flex flex-col gap-0.5">
												{#each m.musts.slice(0, 6) as p (p.id)}
													<PlaceRow
														eager
														place={p}
														visited={visited.has(p.id)}
														verdict={p.verdict}
														note={p.note}
														showCity={m.cities.length > 1}
														onopen={openPlace}
														ontogglevisited={toggleVisited}
													/>
												{/each}
											</ul>
										{:else}
											<p class="px-3 py-3 text-sm text-ink-3">
												{here.must > 0
													? 'Every Must here is ticked.'
													: 'No Must cards in this city.'}
											</p>
										{/if}
										<div class="mt-1 border-t border-border/70 pt-1">
											<CardLink href={placesHref}
												><b class="font-semibold text-foreground">All {plural(here.n, 'card')}</b>
												in {stayLabel}{m.musts.length > 6
													? ` · ${String(m.musts.length - 6)} more Must`
													: ''}</CardLink
											>
										</div>
									</div>
								</Block>
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			{#if answers.length > 0}
				<div
					class={cn(
						'order-5 min-w-0 xl:order-none xl:col-span-1',
						m.tasksTotal === 0 && 'md:col-span-2',
						hasBook || hasPlaces
							? 'xl:col-start-1 xl:row-start-2'
							: 'xl:col-start-2 xl:row-start-1',
						hasBook ? '3xl:col-start-3' : '3xl:col-start-2',
						hasPlaces ? '3xl:row-start-2' : '3xl:row-span-2 3xl:row-start-1',
					)}
				>
					<Block
						title="Latest answers"
						small={plural(answers.length, 'answer')}
						testid="answers"
						icon={MessageCircleQuestionIcon}
					>
						<div class="flex flex-col panel p-1.5">
							<ul class="flex flex-col divide-y divide-border/70">
								{#each answers.slice(0, 3) as a (a.id)}
									<AnswerRow
										answer={a}
										href={answerHref(a.id)}
										onopenabout={(kind: SheetTarget['kind'], id: string) => {
											sheet = { kind, id };
										}}
									/>
								{/each}
							</ul>
							<div class="mt-1 border-t border-border/70 pt-1">
								<CardLink href={answersHref}
									><b class="font-semibold text-foreground">All answers</b>, by country</CardLink
								>
							</div>
						</div>
					</Block>
				</div>
			{/if}
		</div>
	{/if}
</section>

{#if detail}
	<TripSheet
		open
		eyebrow={`${or(detail.mode, 'Transfer')}${detail.start ? ` · ${fmtDay(detail.start)}` : ''}`}
		title={or(detail.title, 'Transfer')}
		onclose={() => {
			detailId = null;
		}}
	>
		<TransferPlan leg={detail} {legs} />
		<div class="flex flex-wrap gap-2 pt-1 pb-2">
			<span class="flex-1"></span>
			{#if onedit}
				<Button
					variant="outline"
					onclick={() => {
						onedit(detail.id);
					}}>Edit</Button
				>
			{/if}
			<Button
				onclick={() => {
					detailId = null;
				}}>Close</Button
			>
		</div>
	</TripSheet>
{/if}

{#if form}
	<TripForm
		target={form}
		docs={trip.col(form.col)}
		{countries}
		onclose={() => {
			form = null;
		}}
	/>
{/if}

<PlaceSheet
	target={sheet}
	onclose={() => {
		sheet = null;
	}}
/>
