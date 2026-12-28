<!--
	A card's cover photo on its own: the whole picture, uncropped, over a dark backdrop, with nothing written on it.
	A tap anywhere, the Close button, Escape or the phone's Back gesture closes it.
	While the big rendition loads, the size the card already showed stands in (Photo.svelte), else a quiet box in the
	photo's own shape. A few seconds without it, or a failure, says so with "Try again".
-->
<script lang="ts">
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import XIcon from '@lucide/svelte/icons/x';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import type { ImageSet } from '#lib/content/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import Photo from './Photo.svelte';
	import type { PhotoStatus } from './Photo.types.ts';

	interface Props {
		/** null: closed. */
		photo: { image: ImageSet; name: string } | null;
		onclose: () => void;
	}

	let { photo, onclose }: Props = $props();
	const srcset = $derived(
		photo === null ? '' : photo.image.srcset.map((s) => `${s.url} ${String(s.width)}w`).join(', '),
	);
	let big: { retry: () => void } | undefined = $state();
	let status = $state<PhotoStatus>('loading');
	const w = $derived(photo?.image.width ?? 4);
	const h = $derived(photo?.image.height ?? 3);
</script>

<Dialog.Root
	open={photo !== null}
	onOpenChange={(next: boolean) => {
		if (!next) onclose();
	}}
>
	<Dialog.Portal>
		<DialogPrimitive.Content
			class="fixed inset-0 z-50 bg-scrim/90 outline-none supports-backdrop-filter:backdrop-blur-md data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
			data-photo-viewer
		>
			{#if photo !== null}
				<Dialog.Title class="sr-only">{`Photo of ${photo.name}`}</Dialog.Title>
				<DialogPrimitive.Close
					class="absolute inset-0 size-full cursor-zoom-out outline-none"
					aria-label="Close the photo"
				>
					<span class="absolute inset-2 md:inset-6">
						<!-- The photo's own shape: an SVG scales like object-contain. -->
						<svg
							viewBox={`0 0 ${String(w)} ${String(h)}`}
							class="absolute inset-0 size-full"
							aria-hidden="true"
						>
							<rect width={w} height={h} class="fill-on-scrim/10" />
						</svg>
						<Photo
							bind:this={big}
							src={photo.image.src}
							{srcset}
							sizes="100vw"
							alt={photo.image.alt === '' ? photo.name : photo.image.alt}
							eager
							fit="contain"
							onstatus={(s: PhotoStatus) => {
								status = s;
							}}
						/>
					</span>
					<span
						class="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-scrim/60 text-on-scrim shadow-flat backdrop-blur-sm"
						aria-hidden="true"
					>
						<XIcon class="size-5" />
					</span>
				</DialogPrimitive.Close>
				{#if status === 'slow' || status === 'failed'}
					<div
						class="pointer-events-none absolute inset-x-3 bottom-safe flex justify-center"
						data-photo-trouble
					>
						<div
							class="pointer-events-auto flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-card py-2 pr-2 pl-4 text-sm shadow-big"
						>
							<p role="status">
								{status === 'slow'
									? 'The connection is slow. The full photo is still loading.'
									: 'The full photo did not load.'}
							</p>
							<Button
								class="h-11 xl:h-9"
								onclick={() => {
									big?.retry();
								}}><RotateCw data-icon="inline-start" />Try again</Button
							>
						</div>
					</div>
				{/if}
			{/if}
		</DialogPrimitive.Content>
	</Dialog.Portal>
</Dialog.Root>
