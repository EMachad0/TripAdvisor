<!--
	The Prep section's pages (old #subtabs row for Prep): To do with the open-task badge, Bag, and Offline (the
	offline copy of the site). `/prep` itself shows To do, as the old Prep tab opened #/todo.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SubNav from '#lib/components/shell/SubNav.svelte';

	interface Props {
		openTasks: number;
	}

	let { openTasks }: Props = $props();
	const path = $derived(page.url.pathname);
	const under = (p: string): boolean => path === p || path.startsWith(`${p}/`);
	const onBag = $derived(under('/prep/bag'));
	const onOffline = $derived(under('/prep/offline'));
	const links = $derived([
		{
			href: resolve('/(app)/prep/todo'),
			label: 'To do',
			on: !onBag && !onOffline,
			badge: openTasks,
		},
		{ href: resolve('/(app)/prep/bag'), label: 'Bag', on: onBag, badge: 0 },
		{ href: resolve('/(app)/prep/offline'), label: 'Offline', on: onOffline, badge: 0 },
	]);
</script>

<SubNav label="Prep pages" {links} />
