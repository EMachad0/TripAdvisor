<!--
	In place of the pen on a row that comes from a booked leg (a booking is recorded on its leg, never here): a
	link to that leg on the Itinerary. The guest sees it too, since it only opens a page.
-->
<script lang="ts">
	import RouteIcon from '@lucide/svelte/icons/route';
	import { Button } from '#lib/components/ui/button/index.js';
	import { legHref } from '../trip/links.ts';

	interface Props {
		legId: string;
		/** What the row is, for the accessible name ("Open in the itinerary: G102 Shanghai → Beijing"). */
		label: string;
	}

	let { legId, label }: Props = $props();
</script>

<Button
	href={legHref(legId)}
	variant="ghost"
	size="icon"
	class="-my-2 -mr-2 size-11 shrink-0 xl:-my-1 xl:-mr-1.5 xl:size-8"
	aria-label={`Open in the itinerary: ${label}`}
	title="Open in the itinerary"
	data-testid="leg-link"
>
	<RouteIcon />
</Button>
