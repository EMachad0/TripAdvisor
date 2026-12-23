// What the sheet makes of its iframe: a page, nothing yet, or something that is not the page.
import { describe, expect, test } from 'vitest';
import { frameState } from './sheet-page.ts';

interface Doc {
	url: string;
	readyState?: DocumentReadyState;
	/** Links the platform's stylesheet. */
	linked?: boolean;
	/** The stylesheet has loaded. */
	styled?: boolean;
}

const frame = (d: Doc | null) => ({
	contentDocument:
		d === null
			? null
			: ({
					URL: d.url,
					readyState: d.readyState ?? 'complete',
					querySelector: () => (d.linked === true ? {} : null),
					styleSheets: d.styled === true ? [{ href: 'https://trip.test/assets/atr.css' }] : [],
				} as unknown as Document),
});
const PAGE = 'https://trip.test/place/shibuya-sky?embed=1';

describe('frameState', () => {
	test('the empty document an iframe starts with is not the page', () => {
		expect(frameState(frame({ url: 'about:blank' }), false)).toBe('waiting');
		expect(frameState(frame({ url: 'about:blank' }), true)).toBe('waiting');
	});

	test('the browser error page (another origin) is a failure', () => {
		expect(frameState(frame(null), true)).toBe('failed');
	});

	test('the page is ready once loaded, or as soon as its text and styles are there', () => {
		expect(frameState(frame({ url: PAGE, linked: true }), true)).toBe('ready');
		const text = { url: PAGE, linked: true, readyState: 'interactive' } as const;
		expect(frameState(frame({ ...text, styled: true }), false)).toBe('ready');
		expect(frameState(frame(text), false)).toBe('waiting');
		expect(frameState(frame({ ...text, styled: true, readyState: 'loading' }), false)).toBe(
			'waiting',
		);
	});

	test('an offline or server error page at the same address is a failure', () => {
		expect(frameState(frame({ url: PAGE }), true)).toBe('failed');
		expect(frameState(frame({ url: PAGE, readyState: 'loading' }), false)).toBe('waiting');
	});

	test('the sign-in form shows when the session ended', () => {
		expect(frameState(frame({ url: 'https://trip.test/login?redirectTo=x' }), true)).toBe('ready');
	});
});
