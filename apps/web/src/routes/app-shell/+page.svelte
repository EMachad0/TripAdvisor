<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	// Only reached by typing the address: go to the app.
	onMount(() => void goto(resolve('/(app)'), { replaceState: true }));
</script>
