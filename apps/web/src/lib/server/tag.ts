// The short hash that says which bytes a page or file has (TAG_HEADER). The phone computes the same one over a page it
// saved before pages carried a tag (#lib/offline/saved-tags.ts).
import crypto from 'node:crypto';

export const tagOf = (data: string | Uint8Array): string =>
	crypto.createHash('sha256').update(data).digest('hex').slice(0, 12);
