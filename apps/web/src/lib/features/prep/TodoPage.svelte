<!-- The To do page with its data (shared by /prep and /prep/todo). -->
<script lang="ts">
	import { getAppData } from '#lib/content/app-data.svelte.js';
	import { verdictsOf } from '#lib/features/cards/index.js';
	import { skippedCityIds } from '../today/booking.ts';
	import { todayPlaces } from '../today/model.ts';
	import TripGate from '../money/TripGate.svelte';
	import { useTrip } from '../money/trip-query.svelte.ts';
	import TodoView from './TodoView.svelte';

	const app = getAppData();
	const trip = useTrip();
	// Book ahead's inputs, read the way Today reads them: the cards with their live calls, and the skipped cities.
	const places = $derived(
		todayPlaces(
			app.content.places,
			verdictsOf(app.feedback).place,
			app.feedback?.notes.place ?? {},
			app.feedback?.ratings ?? {},
		),
	);
	const skippedCities = $derived(skippedCityIds(verdictsOf(app.feedback).area));
</script>

<TripGate query={trip}>
	{#snippet children(data)}
		<TodoView
			trip={data}
			countries={app.content.countries}
			canEdit={!app.isGuest}
			{places}
			{skippedCities}
		/>
	{/snippet}
</TripGate>
