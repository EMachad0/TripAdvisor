<script lang="ts">
	import './layout.css';
	import { createSvelteAuthClient } from '@mmailaender/convex-better-auth-svelte/svelte';
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.js';
	import { bootDone } from '#lib/components/shell/boot.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Every page but the sign-in page is for signed-in visitors, so the socket fetches its token at once instead of
	// waiting for the session first. If there is no session after all, #lib/sync/session.svelte.ts finds out.
	createSvelteAuthClient({
		authClient,
		getServerState: () => ({ isAuthenticated: page.route.id !== '/login' }),
	});

	// An error page is on screen: nothing else will take the boot frame away.
	$effect(() => {
		if (page.error !== null) bootDone();
	});

	// Route changes cross-fade where the browser supports view transitions (timing in layout.css). Only between
	// different pages: a change of query or hash on the same page stays instant.
	onNavigate((navigation) => {
		if (typeof document.startViewTransition !== 'function') return;
		if (navigation.from?.url.pathname === navigation.to?.url.pathname) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return new Promise<void>((done) => {
			document.startViewTransition(async () => {
				done();
				await navigation.complete;
			});
		});
	});
</script>

{@render children()}
