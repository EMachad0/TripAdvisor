// The boot frame: the static page the shell shows until the app is on screen (boot-frame.html, put in the HTML by
// #lib/server/shell-html.ts). It covers the page, so the app only has to take it away.

/** Take the boot frame away: the app, or a message of its own, is on screen. */
export function bootDone(): void {
	document.getElementById('atr-boot')?.remove();
}
