<!--
	Nothing is saved on this device yet and the connection does not deliver it. Says so and offers another try; the
	app also keeps trying by itself, and opens as soon as the content arrives.
-->
<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	interface Props {
		onretry: () => Promise<void>;
	}

	let { onretry }: Props = $props();
	let trying = $state(false);

	async function again(): Promise<void> {
		trying = true;
		try {
			await onretry();
		} finally {
			trying = false;
		}
	}
</script>

<svelte:head>
	<title>No connection · Asia Trip Ranker</title>
</svelte:head>

<main class="flex min-h-svh items-center justify-center p-6 pt-safe">
	<div class="flex w-full max-w-sm flex-col gap-4" role="alert">
		<h1 class="font-serif text-3xl font-semibold tracking-tight">The trip did not load</h1>
		<p class="text-muted-foreground">
			It is not saved on this device yet, and the connection is too slow or not there. It opens by
			itself once it arrives.
		</p>
		<Button type="button" size="lg" class="h-11 w-full" disabled={trying} onclick={again}>
			{#if trying}<Spinner data-icon="inline-start" />{/if}
			{trying ? 'Trying…' : 'Try again'}
		</Button>
	</div>
</main>
