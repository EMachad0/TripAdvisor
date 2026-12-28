// The content sections as they go out (GET /api/content and /api/content/<section>/<hash>): JSON, hashed, and
// compressed once per process and content. Brotli at its best level takes seconds of CPU for the whole model, so it
// runs off the main thread, once, right after the content is read (`warm`).
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import {
	SECTIONS,
	splitContent,
	type ContentManifest,
	type SectionName,
} from '../content/sections.ts';
import type { ContentPayload } from '../content/types.ts';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

export type Encoding = 'br' | 'gzip' | 'identity';

/** The best encoding a request accepts. */
export function encodingFor(accept: string | null): Encoding {
	const names = (accept ?? '')
		.split(',')
		.filter((e) => !/;\s*q=0(\.0*)?\s*$/.test(e))
		.map((e) => e.split(';')[0]?.trim());
	if (names.includes('br')) return 'br';
	return names.includes('gzip') ? 'gzip' : 'identity';
}

class Section {
	readonly hash: string;
	readonly #json: Buffer;
	readonly #encoded = new Map<Encoding, Promise<Buffer>>();

	constructor(data: unknown) {
		this.#json = Buffer.from(JSON.stringify(data));
		this.hash = crypto.createHash('sha256').update(this.#json).digest('hex').slice(0, 16);
	}

	bytes(encoding: Encoding): Promise<Buffer> {
		let made = this.#encoded.get(encoding);
		if (made === undefined) {
			made = this.#encode(encoding);
			this.#encoded.set(encoding, made);
		}
		return made;
	}

	#encode(encoding: Encoding): Promise<Buffer> {
		switch (encoding) {
			case 'br':
				return brotli(this.#json, {
					params: { [zlib.constants.BROTLI_PARAM_SIZE_HINT]: this.#json.length },
				});
			case 'gzip':
				return gzip(this.#json, { level: 9 });
			case 'identity':
				return Promise.resolve(this.#json);
		}
	}
}

export class ContentSections {
	readonly manifest: ContentManifest;
	readonly #sections: Record<SectionName, Section>;

	constructor(payload: ContentPayload) {
		const data = splitContent(payload);
		this.#sections = {
			places: new Section(data.places),
			areas: new Section(data.areas),
			answers: new Section(data.answers),
			rest: new Section(data.rest),
		};
		this.manifest = {
			version: payload.version,
			sections: {
				places: this.#sections.places.hash,
				areas: this.#sections.areas.hash,
				answers: this.#sections.answers.hash,
				rest: this.#sections.rest.hash,
			},
		};
	}

	/** A section's bytes, or null when `hash` is not the current one (the content changed since the manifest). */
	bytes(name: SectionName, hash: string, encoding: Encoding): Promise<Buffer> | null {
		const section = this.#sections[name];
		return section.hash === hash ? section.bytes(encoding) : null;
	}

	/** Compress everything now, so no visitor waits for it. */
	async warm(): Promise<void> {
		await Promise.all(SECTIONS.map((s) => this.#sections[s].bytes('br')));
	}
}

const made = new WeakMap<ContentPayload, ContentSections>();

/** The sections of a content payload (made once per payload object). */
export function sectionsOf(payload: ContentPayload): ContentSections {
	let sections = made.get(payload);
	if (sections === undefined) {
		sections = new ContentSections(payload);
		made.set(payload, sections);
	}
	return sections;
}
