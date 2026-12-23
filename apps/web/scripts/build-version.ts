// Kit's version name (vite.config.ts): a hash of the files the client build is made from, so a deploy that only
// touches content (places/, areas/, answers/, config/) keeps the version, and with it every hashed file and the
// service worker. Open tabs and saved copies then have nothing to fetch.
//
// Computed from the files alone: the image build has no .git. Paths are relative to the repo root and sorted, and
// only names and bytes count, so a laptop, CI and the image agree. It is not the commit: GET /healthz reports that
// from the server's environment (src/lib/server/commit.ts), and the `src-` prefix keeps the two from being confused.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * What the client build reads, relative to the repo root. @atr/platform is absent on purpose: it is ssr.external and
 * only src/lib/server and *.server.ts import it, so no byte of it reaches the client. Dependencies are covered by the
 * lockfile and the patches. Every entry must also be in the image's build context (Dockerfile.dockerignore).
 */
export const BUILD_INPUTS = [
	'apps/web/src',
	'apps/web/static',
	'apps/web/embed',
	'apps/web/package.json',
	'apps/web/tsconfig.json',
	'apps/web/vite.config.ts',
	// vite.config.ts imports it
	'apps/web/e2e/slot.ts',
	'packages/shared/src',
	'packages/shared/package.json',
	'packages/shared/tsconfig.json',
	'tooling/tsconfig.base.json',
	'patches',
	'pnpm-lock.yaml',
] as const;

/** Files under the inputs that never reach a build: tests (*.test.ts, src/convex/test.*.ts), local env, Finder's. */
export function isBuildInput(name: string): boolean {
	return !/\.test\.ts$|^test\..+\.ts$|^\.env($|\.)|^\.DS_Store$/.test(name);
}

function walk(file: string, out: string[]): void {
	// statSync throws on a missing input: better a failed build than a hash that silently leaves something out.
	if (!fs.statSync(file).isDirectory()) {
		out.push(file);
		return;
	}
	for (const name of fs.readdirSync(file)) if (isBuildInput(name)) walk(path.join(file, name), out);
}

/** `src-<16 hex>` over the names and contents of every file under `inputs`. */
export function buildVersion(root: string, inputs: readonly string[] = BUILD_INPUTS): string {
	const files: string[] = [];
	for (const input of inputs) walk(path.join(root, input), files);
	const lines = files.map((file) => {
		const name = path.relative(root, file).split(path.sep).join('/');
		const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
		return `${name}\0${digest}\n`;
	});
	const hash = crypto.createHash('sha256').update(lines.sort().join('')).digest('hex');
	return `src-${hash.slice(0, 16)}`;
}
