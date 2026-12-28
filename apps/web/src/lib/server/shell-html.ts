// The HTML of an app page. The app renders in the browser only, so Kit's page is empty until its scripts have run;
// this puts the boot frame in it, which needs nothing else to show. The stylesheets move below the frame: in <head>
// they hold back the first paint until they have arrived, which on a bad link is a blank screen. They stay above
// Kit's script, which therefore still waits for them.
const STYLESHEET = /[ \t]*<link [^>]*rel="stylesheet"[^>]*>\n?/g;

export function shellHtml(html: string, frame: string): string {
	const head = html.indexOf('</head>');
	const body = /<body[^>]*>/.exec(html);
	if (head < 0 || body === null) return html;
	const links = html.slice(0, head).match(STYLESHEET) ?? [];
	const start = body.index + body[0].length;
	return [
		html.slice(0, head).replace(STYLESHEET, ''),
		html.slice(head, start),
		'\n',
		frame,
		...links,
		html.slice(start),
	].join('');
}

/** Whether a route is an app screen (rendered in the browser only). */
export const isAppRoute = (routeId: string | null): boolean =>
	routeId === '/app-shell' || routeId?.startsWith('/(app)') === true;
