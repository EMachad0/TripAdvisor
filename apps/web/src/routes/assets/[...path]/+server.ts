// GET /assets/*: atr.css and its fonts for the platform pages (old Cache-Control: max-age=3600). Written once per
// process by the platform's copyAssets into <map cache>/game-assets, as the old server did at start.
import { assetsDir } from '#lib/server/assets.js';
import { fileResponse, inside } from '../../media/serve.server.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) =>
	fileResponse(inside(assetsDir(), params.path), 'max-age=3600', 'bytes');
