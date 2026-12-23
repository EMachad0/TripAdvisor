<!--
	A card photo from an ImageSet (responsive srcset). When there is none, or it fails to load, the fallback snippet
	shows instead (the old card printed the local name in large type). Loading, failing and trying again: Photo.svelte.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Photo from '#lib/components/shared/Photo.svelte';
	import type { ImageSet } from '#lib/content/types.js';

	interface Props {
		image: ImageSet | null;
		sizes: string;
		alt?: string;
		/** On the first screen: loads at once, not when scrolled to. */
		eager?: boolean;
		fallback: Snippet;
	}

	let { image, sizes, alt = '', eager = false, fallback }: Props = $props();
	const srcset = $derived(
		image === null ? '' : image.srcset.map((s) => `${s.url} ${String(s.width)}w`).join(', '),
	);
</script>

<Photo
	src={image?.src ?? null}
	{srcset}
	{sizes}
	{alt}
	width={image?.width ?? undefined}
	height={image?.height ?? undefined}
	{eager}
	{fallback}
/>
