<!--
	Prep → Offline: save the whole site on this device (#lib/offline/download.svelte.ts) before a flight, a border or
	a day without signal, and see what is saved. The download runs in the page with a progress bar and can be
	stopped; Save again carries on where it stopped and, later, fetches only what changed.

	Layout: the status panel and the "what it keeps" panel side by side from the Fold's inner screen up, stacked on
	the cover screen with the button full width at the thumb.
-->
<script lang="ts">
	import CloudDownload from '@lucide/svelte/icons/cloud-download';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import { onMount } from 'svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import PageHeader from '#lib/components/shell/PageHeader.svelte';
	import { offlineCopy as copy } from '#lib/offline/download.svelte.js';
	import { formatBytes } from '#lib/offline/plan.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** The content version the app shows now (ContentPayload.version). */
		contentVersion: string;
		places: number;
		areas: number;
	}

	let { contentVersion, places, areas }: Props = $props();

	let online = $state(true);
	let installed = $state(true);
	let confirmRemove = $state(false);

	onMount(() => {
		online = navigator.onLine;
		installed = matchMedia('(display-mode: standalone)').matches;
		const on = (): void => {
			online = true;
			void copy.check();
		};
		const off = (): void => {
			online = false;
		};
		addEventListener('online', on);
		addEventListener('offline', off);
		void copy.load();
		if (navigator.onLine) void copy.check();
		return () => {
			removeEventListener('online', on);
			removeEventListener('offline', off);
		};
	});

	const pct = $derived(copy.total > 0 ? Math.round((copy.done / copy.total) * 100) : 0);
	const meta = $derived(copy.meta);
	const current = $derived(meta !== null && meta.content === contentVersion);
	const when = $derived(
		meta === null
			? ''
			: new Date(meta.savedAt).toLocaleString('en-GB', {
					weekday: 'short',
					day: 'numeric',
					month: 'short',
					hour: '2-digit',
					minute: '2-digit',
				}),
	);
	const size = $derived(copy.manifest === null ? null : formatBytes(copy.manifest.bytes));
	const status = $derived.by((): { label: string; tone: 'ok' | 'maybe' | 'muted' } | null => {
		if (meta === null || copy.running) return null;
		if (!meta.complete) return { label: 'Partly saved', tone: 'maybe' };
		if (!current) return { label: 'New content since', tone: 'maybe' };
		return { label: 'Up to date', tone: 'ok' };
	});
	const action = $derived(meta === null ? 'Save for offline' : 'Update offline copy');
</script>

<svelte:head>
	<title>Offline · Asia Trip Ranker</title>
</svelte:head>

<div class="page">
	<PageHeader
		eyebrow="Prep"
		title="Offline"
		section="Prep"
		lede="Save the whole trip on this device before a flight, a border or a day without signal. Every screen, place, photo and map then opens with no network."
	>
		{#snippet actions()}
			{#if copy.running}
				<Button
					type="button"
					variant="outline"
					size="lg"
					class="max-md:flex-1"
					disabled={copy.stopping}
					onclick={() => {
						copy.stop();
					}}>{copy.stopping ? 'Stopping…' : 'Stop'}</Button
				>
			{:else}
				<Button
					type="button"
					size="lg"
					class="max-md:flex-1"
					disabled={!online || !copy.supported || !copy.loaded}
					onclick={() => void copy.save()}
				>
					<CloudDownload data-icon="inline-start" />{action}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>

	<div class="grid gap-4 md:grid-cols-2 md:gap-6">
		<section
			class="relative overflow-hidden panel p-5 md:p-6"
			aria-label="Offline copy on this device"
		>
			<div
				class="pointer-events-none absolute -top-24 -right-16 size-52 rounded-full bg-cat/8 blur-3xl"
				aria-hidden="true"
			></div>
			<div class="relative flex flex-col gap-4">
				<div class="flex items-start justify-between gap-3">
					<div class="min-w-0">
						<p class="eyebrow">This device</p>
						<p
							class="mt-1.5 font-serif text-3xl leading-tight font-semibold tracking-tight"
							data-testid="offline-state"
						>
							{#if copy.running}
								Saving <span class="nums">{pct}%</span>
							{:else if meta !== null}
								Saved
							{:else}
								Not saved yet
							{/if}
						</p>
					</div>
					{#if status !== null}
						<span
							class={cn(
								'mt-1 inline-flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-medium',
								status.tone === 'ok' && 'bg-ok/12 text-ok',
								status.tone === 'maybe' && 'bg-maybe/12 text-maybe',
							)}>{status.label}</span
						>
					{/if}
				</div>

				{#if copy.running}
					<div class="flex flex-col gap-2">
						<Progress
							class="h-2"
							value={copy.done}
							max={Math.max(copy.total, 1)}
							aria-label="Offline download"
						/>
						<p class="text-sm text-muted-foreground nums">
							{copy.done.toLocaleString('en')} of {copy.total.toLocaleString('en')} files{#if copy.failed > 0}
								· {copy.failed} failed{/if}
						</p>
						<p class="text-sm text-muted-foreground">
							Keep this screen open. You can move around the app meanwhile.
						</p>
					</div>
				{:else if meta !== null}
					<dl class="grid grid-cols-2 gap-3 text-sm">
						<div class="rounded-xl bg-muted/60 p-3">
							<dt class="text-muted-foreground">Saved</dt>
							<dd class="mt-0.5 font-medium">{when}</dd>
						</div>
						<div class="rounded-xl bg-muted/60 p-3">
							<dt class="text-muted-foreground">On this device</dt>
							<dd class="mt-0.5 font-medium nums">
								{copy.usage === null
									? `${meta.saved.toLocaleString('en')} files`
									: formatBytes(copy.usage)}
							</dd>
						</div>
					</dl>
					{#if !meta.complete}
						<p class="text-sm text-muted-foreground">
							{meta.failed > 0
								? `${String(meta.failed)} files could not be saved.`
								: 'The download was stopped.'}
							Press {action} to finish: it only fetches what is missing.
						</p>
					{:else if !current}
						<p class="text-sm text-muted-foreground">
							Places or answers changed after this copy. Update it while you have Wi-Fi.
						</p>
					{/if}
				{:else}
					<p class="text-sm text-muted-foreground">
						Screens you have opened are kept, but nothing else is. Save the copy over Wi-Fi{size ===
						null
							? ''
							: `: about ${size}`}.
					</p>
				{/if}

				{#if copy.error !== null}
					<Alert.Root variant="destructive">
						<CircleAlert />
						<Alert.Title>The download stopped</Alert.Title>
						<Alert.Description>{copy.error}</Alert.Description>
					</Alert.Root>
				{/if}
				{#if !online && !copy.running}
					<p class="text-sm text-muted-foreground">You are offline. Saving needs a connection.</p>
				{/if}
				{#if !copy.supported && copy.loaded}
					<p class="text-sm text-muted-foreground">
						This browser cannot keep an offline copy. Use Chrome on the phone.
					</p>
				{/if}

				{#if meta !== null && !copy.running}
					<div>
						<AlertDialog.Root bind:open={confirmRemove}>
							<AlertDialog.Trigger>
								{#snippet child({ props })}
									<Button {...props} type="button" variant="ghost" size="sm"
										>Remove from this device</Button
									>
								{/snippet}
							</AlertDialog.Trigger>
							<AlertDialog.Content>
								<AlertDialog.Header>
									<AlertDialog.Title>Remove the offline copy?</AlertDialog.Title>
									<AlertDialog.Description>
										The saved pages, photos and maps are deleted from this device. Nothing on the
										site changes, and you can save it again later.
									</AlertDialog.Description>
								</AlertDialog.Header>
								<AlertDialog.Footer>
									<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
									<AlertDialog.Action
										variant="destructive"
										onclick={() => {
											confirmRemove = false;
											void copy.remove();
										}}>Remove</AlertDialog.Action
									>
								</AlertDialog.Footer>
							</AlertDialog.Content>
						</AlertDialog.Root>
					</div>
				{/if}
			</div>
		</section>

		<section class="panel p-5 md:p-6" aria-labelledby="offline-keeps">
			<h2 id="offline-keeps" class="eyebrow">What it keeps</h2>
			<ul class="mt-3 flex flex-col gap-2.5 text-sm leading-relaxed">
				<li>
					Every screen: Today, Trip, Places, Decide, Money and Prep, with your bookings and route as
					last synced.
				</li>
				<li>
					All <span class="nums">{places}</span> place and <span class="nums">{areas}</span> area pages,
					their photos, maps and answers.
				</li>
				<li>
					Ticks, notes and calls made offline wait on the device and go up when you are back online.
				</li>
				<li class="text-muted-foreground">
					Not the street tiles of the city map: its pins and list still work.
				</li>
			</ul>
			<h2 class="mt-6 eyebrow">Tips</h2>
			<ul class="mt-3 flex flex-col gap-2.5 text-sm leading-relaxed text-muted-foreground">
				{#if !installed}
					<li>
						Install the app first (Chrome menu, then Install app) and save from there: it opens
						offline straight from the home screen.
					</li>
				{/if}
				<li>Save again after new cards or answers come in: it only fetches what changed.</li>
				<li>If it stops halfway, press the button again to carry on.</li>
			</ul>
		</section>
	</div>
</div>
