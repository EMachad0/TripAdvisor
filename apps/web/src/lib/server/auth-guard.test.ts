import { expect, test } from 'vitest';
import { answers401, isPublicPath, safeRedirectTarget } from './auth-guard';

test('public paths', () => {
	expect(isPublicPath('/login')).toBe(true);
	expect(isPublicPath('/api/auth/sign-in/username')).toBe(true);
	expect(isPublicPath('/')).toBe(false);
	expect(isPublicPath('/loginx')).toBe(false);
	expect(isPublicPath('/trip')).toBe(false);
	expect(isPublicPath('/healthz')).toBe(true);
	expect(isPublicPath('/healthzx')).toBe(false);
	expect(isPublicPath('/assets/atr.css')).toBe(true);
	expect(isPublicPath('/favicon.ico')).toBe(true);
	expect(isPublicPath('/favicon.icox')).toBe(false);
});

test('redirect targets stay on this site', () => {
	expect(safeRedirectTarget('/trip')).toBe('/trip');
	expect(safeRedirectTarget('//evil.example')).toBe('/');
	expect(safeRedirectTarget('https://evil.example')).toBe('/');
	expect(safeRedirectTarget(null)).toBe('/');
});

test('the endpoints the app reads say 401 instead of redirecting', () => {
	for (const p of ['/api/content', '/api/content/places/0123', '/api/offline', '/api/session'])
		expect([isPublicPath(p), answers401(p)], p).toEqual([false, true]);
	expect(answers401('/api/contents')).toBe(false);
	expect(answers401('/trip')).toBe(false);
	expect(isPublicPath('/app-shell')).toBe(true);
});
