// Files the server does not give (a map that could not be drawn, a photo whose file is gone). They are remembered in
// the copy's record and asked for again at growing intervals, so they neither keep the copy out of date for ever nor
// cost a request on every start. Pure, tested in missing.test.ts.
import type { Miss, OfflineMeta } from '../../service-worker/strategy.ts';

const HOUR = 3_600_000;
const GAPS = [HOUR, 6 * HOUR, 24 * HOUR, 72 * HOUR, 168 * HOUR];
/**
 * After this many times the file is taken as missing. Once is not enough for a 404: during a deploy the old server
 * still answers now and then, and does not have the new files. Any other error may be a crash or too many requests.
 */
const TO_SETTLE = { gone: 2, error: 3 };

/** The record after the server answered `status` for a file it was asked for with `tag`. */
export function missed(
	before: Miss | undefined,
	status: number,
	tag: string | undefined,
	now: number,
): Miss {
	const n = before !== undefined && before.tag === tag ? before.n + 1 : 1;
	const settledAt = status === 404 || status === 410 ? TO_SETTLE.gone : TO_SETTLE.error;
	const settled = n >= settledAt;
	const gap = settled ? (GAPS[Math.min(n - settledAt, GAPS.length - 1)] ?? 0) : 0;
	return {
		...(tag === undefined ? {} : { tag }),
		n,
		settled,
		next: new Date(now + gap).toISOString(),
	};
}

/** Whether to leave a file for later. */
export const tooSoon = (miss: Miss | undefined, tag: string | undefined, now: number): boolean =>
	miss !== undefined && miss.tag === tag && Date.parse(miss.next) > now;

/** Whether a missing file of this copy is worth asking for again. */
export const retryDue = (meta: OfflineMeta, now: number): boolean =>
	Object.values(meta.missing ?? {}).some((m) => Date.parse(m.next) <= now);
