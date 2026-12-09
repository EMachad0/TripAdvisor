// GET /api/offline: the list of what the offline copy saves (#lib/server/offline.ts), for the signed-in visitor
// (the sign-in guard covers it). Never cached: /api is outside the service worker.
import { version } from '$app/env';
import { assetsDir } from '#lib/server/assets.js';
import { getContent } from '#lib/server/content.js';
import { contentFiles } from '#lib/server/maps.js';
import { filesUnder, offlineManifest } from '#lib/server/offline.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	Response.json(
		offlineManifest(contentFiles(), getContent().payload, version, {
			assets: () => filesUnder(assetsDir()),
		}),
		{ headers: { 'cache-control': 'no-store' } },
	);
