import { expect, test } from 'vitest';
import frame from '#lib/components/shell/boot-frame.html?raw';
import { isAppRoute, shellHtml } from './shell-html';

const page = `<html><head>
		<link rel="icon" href="x" />
		<link href="/a.css" rel="stylesheet">
		<link href="/b.js" rel="modulepreload">
	</head>
	<body data-x="1"><div><script>boot()</script></div></body></html>`;

test('the frame can paint before the stylesheets, and the script still waits for them', () => {
	const html = shellHtml(page, '<p>frame</p>');
	const at = ['rel="icon"', '/b.js', '<body', 'frame', '/a.css', 'boot()'].map((s) =>
		html.indexOf(s),
	);
	expect(at).not.toContain(-1);
	expect(at).toEqual([...at].sort((a, b) => a - b));
	expect(html.match(/a\.css/g)).toHaveLength(1);
});

test('the frame needs no script and no other file', () => {
	expect(frame).not.toMatch(/<script|<link|<img|url\(/);
	expect(frame).toContain('The connection is slow');
	expect(frame).toMatch(/<a [^>]*href=""[^>]*>Try again/);
});

test('app routes only', () => {
	expect(isAppRoute('/(app)/trip/map')).toBe(true);
	expect(isAppRoute('/app-shell')).toBe(true);
	expect(isAppRoute('/login')).toBe(false);
	expect(isAppRoute(null)).toBe(false);
});
