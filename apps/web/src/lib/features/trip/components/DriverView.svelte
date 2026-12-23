<!--
	"Show to driver": the address in the local script, as large as the screen allows, to hold out to someone at arm's
	length. Only the place's name, the address and Copy; nothing is fetched, so it works with no signal. The phone's
	Back, Escape and the Close button close it. Mounted only while open.
-->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import XIcon from '@lucide/svelte/icons/x';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { backCloses } from '#lib/components/shared/back-closes.svelte.js';
	import { holdRefresh } from '#lib/components/shell/refresh.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { cn } from '#lib/utils.js';
	import type { LegAddress } from '../format.ts';

	interface Props {
		address: LegAddress;
		/** What the place is called on the page. */
		name: string;
		onclose: () => void;
	}

	let { address: a, name, onclose }: Props = $props();

	$effect(() => holdRefresh());
	backCloses(
		() => true,
		() => {
			onclose();
		},
	);

	/** Every second part is a number to keep on one line: "〒111-0051", "31-11号". */
	const parts = $derived(a.local.split(/(〒?\d+(?:[-–]\d+)*[号號호]?)/));

	/** The largest type that fits the box without breaking a word, again when the phone is turned or unfolded. */
	function fit(text: HTMLElement): () => void {
		const box = text.parentElement;
		if (box === null) return () => undefined;
		const measure = (): void => {
			let lo = 20,
				hi = 200;
			while (hi - lo > 1) {
				const mid = Math.floor((lo + hi) / 2);
				text.style.fontSize = `${String(mid)}px`;
				if (text.scrollHeight <= box.clientHeight && text.scrollWidth <= box.clientWidth) lo = mid;
				else hi = mid;
			}
			text.style.fontSize = `${String(lo)}px`;
		};
		const watch = new ResizeObserver(measure);
		watch.observe(box);
		return () => {
			watch.disconnect();
		};
	}

	let copied: 'no' | 'yes' | 'blocked' = $state('no');
	async function copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(a.local);
			copied = 'yes';
		} catch {
			copied = 'blocked';
		}
	}
</script>

<Dialog.Root
	open
	onOpenChange={(next: boolean) => {
		if (!next) onclose();
	}}
>
	<Dialog.Portal>
		<DialogPrimitive.Content
			class="fixed inset-0 z-50 flex flex-col gap-4 bg-background px-5 pt-safe pb-safe text-foreground outline-none md:px-10"
			data-testid="driver-view"
		>
			<div class="flex items-start gap-3 pt-4 md:pt-8">
				<Dialog.Title class="min-w-0 flex-1 text-left">
					{#if a.localName !== ''}
						<span lang={a.lang} class="block text-2xl leading-tight font-semibold md:text-3xl"
							>{a.localName}</span
						>
						<span class="mt-1 block text-sm font-normal text-muted-foreground">{name}</span>
					{:else}
						<span class="block text-xl leading-tight font-semibold md:text-2xl">{name}</span>
					{/if}
				</Dialog.Title>
				<DialogPrimitive.Close
					class="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					aria-label="Close"
				>
					<XIcon class="size-6" aria-hidden="true" />
				</DialogPrimitive.Close>
			</div>
			<div class="flex min-h-0 flex-1 items-center overflow-y-auto">
				<p
					lang={a.lang}
					class={cn(
						'w-full leading-tight text-balance font-semibold select-text',
						a.lang === 'ko' && 'break-keep',
					)}
					{@attach fit}
				>
					{#each parts as part, i (i)}<span class={cn(i % 2 === 1 && 'whitespace-nowrap')}>{part}</span
						>{/each}
				</p>
			</div>
			<div class="pb-4 md:pb-8">
				<Button variant="outline" size="lg" class="h-12 w-full" onclick={() => void copy()}>
					{#if copied === 'yes'}<CheckIcon data-icon="inline-start" aria-hidden="true" />Copied
					{:else if copied === 'blocked'}Hold the address to copy it
					{:else}<CopyIcon data-icon="inline-start" aria-hidden="true" />Copy address{/if}
				</Button>
			</div>
		</DialogPrimitive.Content>
	</Dialog.Portal>
</Dialog.Root>
