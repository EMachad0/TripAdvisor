<!--
	The sign-in page, the first thing anyone sees: a calm cover (the trip's title, its dates and route) beside the
	form. One column on a phone with the form within thumb reach; two halves from the Fold's inner screen up.
	The form posts without JavaScript too (+page.server.ts), so password managers keep working.
	On a bad link: after a few seconds it says the connection is slow and the button sends again; a network error or no
	answer at all keeps the form, with what was typed, and says so. "Wrong username or password" is only ever a real
	refusal.
-->
<script lang="ts">
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import { enhance } from '$app/forms';
	import { SLOW_MS } from '#lib/components/shared/slow.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { forgetMember } from '#lib/sync/db.js';
	import { cn } from '#lib/utils.js';
	import type { PageProps, SubmitFunction } from './$types';

	let { form }: PageProps = $props();

	/** Longer than the server waits for the sign-in service, so its answer still gets here. */
	const GIVE_UP_MS = 25_000;

	/** `opening`: signed in, the app is loading. */
	let phase = $state<'idle' | 'sending' | 'opening'>('idle');
	let slow = $state(false);
	/** The request never came back: nothing was answered, right or wrong. */
	let lost = $state(false);
	/** Where the sign-in leads, once accepted. */
	let next = $state('/');
	/** Drops the request under way. */
	let drop: () => void = () => undefined;

	const idle = $derived(phase === 'idle');
	const refused = $derived(idle && !lost && form?.message !== undefined && !('unanswered' in form));
	const trouble = $derived.by((): string | null => {
		if (phase === 'opening') return slow ? 'You are signed in. The app is slow to open.' : null;
		if (phase === 'sending') return slow ? 'The connection is slow. Still signing in…' : null;
		if (lost) return 'No answer: the connection failed. Try again.';
		return form?.message !== undefined && !refused ? form.message : null;
	});

	const submit: SubmitFunction = ({ controller }) => {
		drop();
		phase = 'sending';
		slow = false;
		lost = false;
		const late = (): void => {
			slow = true;
		};
		let slowTimer = setTimeout(late, SLOW_MS);
		const giveUp = setTimeout(() => {
			drop();
			phase = 'idle';
			lost = true;
		}, GIVE_UP_MS);
		drop = () => {
			clearTimeout(slowTimer);
			clearTimeout(giveUp);
			controller.abort();
		};
		return async ({ result, update }) => {
			clearTimeout(slowTimer);
			clearTimeout(giveUp);
			slow = false;
			// `update` would swap the form for the error page.
			if (result.type === 'error') {
				phase = 'idle';
				lost = true;
				return;
			}
			if (result.type === 'redirect') {
				phase = 'opening';
				next = result.location;
				slowTimer = setTimeout(late, SLOW_MS);
				// Another member may have been signed in here before; then a full page start, as the new one.
				await forgetMember();
				location.assign(next);
				return;
			}
			await update();
			phase = 'idle';
		};
	};

	/** The route in trip order, each stop in its country colour. */
	const ROUTE = [
		{ name: 'China', dot: 'bg-k2' },
		{ name: 'Thailand', dot: 'bg-k6' },
		{ name: 'Singapore', dot: 'bg-k7' },
		{ name: 'Korea', dot: 'bg-k3' },
		{ name: 'Japan', dot: 'bg-k5' },
		{ name: 'Hong Kong', dot: 'bg-k4' },
	] as const;
</script>

<svelte:head>
	<title>Sign in · Asia Trip Ranker</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="relative isolate grid min-h-svh overflow-hidden md:grid-cols-2">
	<!-- A large, faint "journey" glyph behind the cover. -->
	<span
		lang="zh"
		aria-hidden="true"
		class="pointer-events-none absolute -top-6 -right-4 -z-10 font-serif text-9xl leading-none text-cat/7 select-none md:top-auto md:right-auto md:bottom-10 md:left-1/4 md:scale-300 xl:scale-400"
		>旅</span
	>

	<section
		class="flex flex-col justify-between gap-8 px-6 pt-7 pb-2 md:gap-10 md:border-r md:border-border/60 md:px-10 md:py-12 xl:px-16 xl:py-16 3xl:px-24 3xl:py-20"
	>
		<div class="flex items-center gap-2.5">
			<span
				class="grid size-9 place-items-center rounded-lg font-serif text-lg leading-none font-semibold bg-accent-fill shadow-flat"
				aria-hidden="true">A</span
			>
			<span class="font-serif text-lg font-semibold tracking-tight">Asia Trip</span>
		</div>

		<div
			class="flex max-w-xl flex-col gap-4 motion-safe:animate-in motion-safe:duration-500 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 md:gap-7"
		>
			<p class="eyebrow">Solo, with one bag · Dec 2026 to Feb 2027</p>
			<h1
				class="font-serif text-4xl leading-none font-semibold tracking-tight md:text-6xl xl:text-7xl 3xl:text-8xl"
			>
				Six stops, <em class="font-normal text-cat">one winter.</em>
			</h1>
			<p class="max-w-md text-sm text-muted-foreground md:text-lg">
				The plan for two months on the road: where to sleep, what to eat, what it costs, and what is
				left to pack.
			</p>
			<ol
				class="flex flex-wrap items-center gap-x-1 gap-y-1.5 text-xs md:gap-y-2 md:text-sm"
				aria-label="Route"
			>
				{#each ROUTE as stop, i (stop.name)}
					<li class="flex items-center gap-1">
						{#if i > 0}<span class="text-muted-foreground/70" aria-hidden="true">→</span>{/if}
						<span
							class="inline-flex h-6 items-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-2 font-medium shadow-flat md:h-7 md:px-2.5"
						>
							<i class={cn('size-2 rounded-full', stop.dot)}></i>{stop.name}
						</span>
					</li>
				{/each}
			</ol>
		</div>

		<p class="hidden text-xs text-muted-foreground md:block">
			A private planner. Guests can look at everything and change nothing.
		</p>
	</section>

	<section
		class="flex items-start justify-center px-4 pt-4 pb-10 md:items-center md:px-10 md:py-12"
	>
		<div
			class="w-full max-w-sm rounded-3xl border border-border/70 bg-card p-6 shadow-soft motion-safe:animate-in motion-safe:duration-500 motion-safe:fade-in-0 motion-safe:zoom-in-98 md:p-8"
		>
			<h2 class="font-serif text-2xl font-semibold tracking-tight">Welcome back</h2>
			<p class="mt-1 text-sm text-muted-foreground">Sign in to plan the trip.</p>
			<form method="post" class="mt-6" use:enhance={submit}>
				<Field.FieldGroup>
					<Field.Field data-invalid={refused}>
						<Field.FieldLabel for="username">Username</Field.FieldLabel>
						<Input
							id="username"
							name="username"
							class="h-11"
							autocomplete="username"
							autocapitalize="none"
							spellcheck={false}
							required
							value={form?.username ?? ''}
						/>
					</Field.Field>
					<Field.Field data-invalid={refused}>
						<Field.FieldLabel for="password">Password</Field.FieldLabel>
						<Input
							id="password"
							name="password"
							type="password"
							class="h-11"
							autocomplete="current-password"
							required
							aria-invalid={refused}
						/>
						{#if refused}
							<Field.FieldError>{form?.message}</Field.FieldError>
						{/if}
					</Field.Field>
					{#if trouble !== null}
						<p
							class="flex items-start gap-2.5 rounded-xl bg-warn/10 px-3.5 py-3 text-sm text-foreground"
							role={idle ? 'alert' : 'status'}
						>
							<CloudOff class="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />{trouble}
						</p>
					{/if}
					{#if phase === 'opening'}
						<Button
							size="lg"
							class="mt-1 h-11 w-full"
							disabled={!slow}
							onclick={() => {
								location.assign(next);
							}}
						>
							{#if !slow}<Spinner data-icon="inline-start" />{/if}
							{slow ? 'Try again' : 'Opening the trip…'}
						</Button>
					{:else}
						<Button type="submit" size="lg" class="mt-1 h-11 w-full" disabled={!idle && !slow}>
							{#if !idle && !slow}<Spinner data-icon="inline-start" />{/if}
							{slow ? 'Try again' : idle ? 'Sign in' : 'Signing in…'}
						</Button>
					{/if}
				</Field.FieldGroup>
			</form>
		</div>
	</section>
</main>
