import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { boundedFetch, fetchWhole, Final, rebuilt, retrying } from './patient';

let origin = '';
const server = http.createServer((req, res) => {
	switch (req.url ?? '') {
		case '/slow':
			// 6 chunks, 40 ms apart: longer in all than the idle limit of the tests, never idle that long.
			res.writeHead(200, { 'content-type': 'text/plain' });
			for (let i = 0; i < 6; i++)
				setTimeout(() => {
					res.write(String(i));
					if (i === 5) res.end();
				}, i * 40);
			return;
		case '/trickle':
			res.writeHead(200, { 'content-length': '100' });
			res.write('x');
			return;
		case '/stall':
			return;
		case '/empty':
			res.writeHead(204).end();
			return;
		default:
			res.writeHead(418, { 'x-kept': 'yes' }).end('tea');
	}
});
beforeAll(async () => {
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
	server.closeAllConnections();
	server.close();
});

describe('fetchWhole', () => {
	test('waits for a slow body as long as something keeps arriving', async () => {
		const { body } = await fetchWhole(`${origin}/slow`, {}, 150);
		expect(new TextDecoder().decode(body)).toBe('012345');
	});
	test('gives up on a body that stops, and on an answer that never starts, as a network failure', async () => {
		for (const path of ['/trickle', '/stall']) {
			const failed = await fetchWhole(origin + path, {}, 80).catch((e: unknown) => e);
			expect(failed, path).toBeInstanceOf(TypeError);
			expect((failed as TypeError).message).toBe('Failed to fetch');
		}
	});
	test("follows the caller's own abort", async () => {
		const abort = new AbortController();
		const call = fetchWhole(`${origin}/stall`, { signal: abort.signal }, 5000);
		abort.abort();
		await expect(call).rejects.toMatchObject({ name: 'AbortError' });
	});
	test('a rebuilt response keeps the status, headers and body', async () => {
		const res = await boundedFetch(`${origin}/tea`);
		expect([res.status, res.headers.get('x-kept'), await res.text()]).toEqual([418, 'yes', 'tea']);
		expect(rebuilt(await fetchWhole(`${origin}/empty`)).status).toBe(204);
	});
});

describe('retrying', () => {
	test('tries again, up to the limit', async () => {
		const task = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('no'));
		task.mockResolvedValue('yes');
		await expect(retrying(task, { tries: 3, baseMs: 1 })).resolves.toBe('yes');
		task.mockReset().mockRejectedValue(new Error('never'));
		await expect(retrying(task, { tries: 3, baseMs: 1 })).rejects.toThrow('never');
		expect(task).toHaveBeenCalledTimes(3);
	});
	test('a final failure is not tried again', async () => {
		const task = vi.fn(() => Promise.reject(new Final('gone')));
		await expect(retrying(task, { tries: 3, baseMs: 1 })).rejects.toThrow('gone');
		expect(task).toHaveBeenCalledTimes(1);
	});
});
