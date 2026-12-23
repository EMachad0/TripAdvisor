// The time on a page that stays open: it ticks every 30 s, so the day, the place and the countdowns roll over on
// their own.
export class Now {
	ms = $state(Date.now());

	constructor() {
		$effect(() => {
			const timer = setInterval(() => {
				this.ms = Date.now();
			}, 30_000);
			return () => {
				clearInterval(timer);
			};
		});
	}
}
