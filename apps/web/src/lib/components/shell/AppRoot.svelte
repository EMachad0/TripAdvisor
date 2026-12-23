<!--
	The app once its member and content are known: the app data every screen reads (getAppData), the refresh, the
	offline copy and the frame with its badges.
-->
<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { useQuery } from 'convex-svelte';
	import { goto } from '$app/navigation';
	import { api } from '#convex/_generated/api.js';
	import { setAppData } from '#lib/content/app-data.svelte.js';
	import { contentKeys, keysToTrack } from '#lib/content/derive.js';
	import type { ContentPayload } from '#lib/content/types.js';
	import { DecideData } from '#lib/features/decide/data.svelte.js';
	import { useTrip } from '#lib/features/money/trip-query.svelte.js';
	import { openTasks } from '#lib/features/prep/model.js';
	import type { Me } from '#lib/members.js';
	import { offlineCopy } from '#lib/offline/download.svelte.js';
	import OfflineIndicator from '#lib/offline/OfflineIndicator.svelte';
	import { setWriterRole, write } from '#lib/sync/write.js';
	import AppShell from './AppShell.svelte';
	import { hashTarget } from './hash-links';
	import { useContentRefresh } from './refresh.svelte.js';

	interface Props {
		me: Me;
		content: ContentPayload;
		/** When the content was loaded (ISO). */
		now: string;
		children: Snippet;
	}

	let { me, content, now, children }: Props = $props();

	const feedback = useQuery(api.feedback.state, {});
	const app = setAppData(() => ({ me, content, feedback, now }));
	$effect.pre(() => {
		setWriterRole(me.role);
	});
	useContentRefresh(() => contentKeys(app.content));

	// Old hash links (#/calendar/<d>, #/places/<a+b>, #/home ...) open the new path; plan section 8.
	onMount(() => {
		const target = hashTarget(location.hash);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- hashTarget builds paths of existing routes from the old hash
		if (target !== null) void goto(target, { replaceState: true });
	});

	// The offline copy keeps itself up to date: on start, back online, back to the front, and on new content.
	onMount(() => {
		offlineCopy.start(() => content.version);
	});
	$effect(() => {
		offlineCopy.auto(content.version);
	});

	// Section badges (old secBadge): Decide counts what is left to call, Prep the open tasks.
	const decide = new DecideData();
	const trip = useTrip();
	const badges = $derived({
		'/decide': decide.counts.areasLeft + decide.counts.placesLeft + decide.counts.holidayOpen,
		'/prep': openTasks(trip.data),
	});

	// First-seen bookkeeping (the old GET /api/state wrote it on read): once feedback has loaded, the owner's
	// client records keys it has not seen yet. Guests never write. One call per content version.
	let trackedVersion: string | null = null;
	$effect(() => {
		const seen = app.feedback;
		if (app.isGuest || seen === undefined || trackedVersion === content.version) return;
		trackedVersion = content.version;
		const keys = keysToTrack(content, seen);
		if (keys.length > 0 || seen.firstRun === null) {
			void write('feedback.trackSeen', { keys }, { quiet: true });
		}
	});
</script>

<AppShell role={me.role} username={me.username} {badges}>
	{#snippet status()}
		<OfflineIndicator contentVersion={content.version} />
	{/snippet}
	{@render children()}
</AppShell>
