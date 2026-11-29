<!--
	A card's cover photo on its own: the whole picture, uncropped, over a dark backdrop, with nothing written on it.
	A tap anywhere, the Close button, Escape or the phone's Back gesture closes it.
-->
<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import type { ImageSet } from '#lib/content/types.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	interface Props {
		/** null: closed. */
		photo: { image: ImageSet; name: string } | null;
		onclose: () => void;
	}

	let { photo, onclose }: Props = $props();
	const srcset = $derived(
		photo === null ? '' : photo.image.srcset.map((s) => `${s.url} ${String(s.width)}w`).join(', '),
	);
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
					<img
						src={photo.image.src}
						{srcset}
						sizes="100vw"
						alt={photo.image.alt === '' ? photo.name : photo.image.alt}
						decoding="async"
						draggable="false"
						class="absolute inset-0 size-full object-contain p-2 select-none md:p-6"
					/>
					<span
						class="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-scrim/60 text-on-scrim shadow-flat backdrop-blur-sm"
						aria-hidden="true"
					>
						<XIcon class="size-5" />
					</span>
				</DialogPrimitive.Close>
			{/if}
		</DialogPrimitive.Content>
	</Dialog.Portal>
</Dialog.Root>
