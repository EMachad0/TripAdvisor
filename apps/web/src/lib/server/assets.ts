// The platform pages' atr.css and its fonts (served at /assets/*): written once per process by the platform's
// copyAssets into <map cache>/game-assets, as the old server did at start. Shared by the /assets route and the
// offline manifest, which lists them.
import fs from 'node:fs';
import path from 'node:path';
import { mapCacheDir } from './maps.ts';
import * as platform from './platform.js';

const { copyAssets } = platform as typeof platform & { copyAssets: (dir: string) => string };

let dir: string | null = null;

/** The folder /assets/* is served from (written on first use). */
export function assetsDir(): string {
	if (dir === null) {
		const target = path.join(mapCacheDir(), 'game-assets');
		fs.mkdirSync(target, { recursive: true });
		dir = copyAssets(target);
	}
	return dir;
}
