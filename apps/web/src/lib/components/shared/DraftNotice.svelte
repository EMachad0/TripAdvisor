<!-- The line at the top of a form that opened with what was typed last time (drafts.ts), and the way out of it. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import { hideDraftToast } from './drafts.ts';

	interface Props {
		onstartover: () => void;
		class?: string;
	}

	let { onstartover, class: className }: Props = $props();
	onMount(hideDraftToast);
</script>

<div
	class={cn(
		'flex items-center gap-3 rounded-xl bg-muted/60 py-1.5 pr-1.5 pl-3.5 text-sm text-ink-2',
		className,
	)}
	data-testid="draft-notice"
>
	<p class="min-w-0 flex-1">This is what you typed before. It is not saved yet.</p>
	<Button type="button" variant="ghost" size="sm" class="max-md:h-11" onclick={onstartover}
		>Start over</Button
	>
</div>
