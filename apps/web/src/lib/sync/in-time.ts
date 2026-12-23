export class NoAnswer extends Error {}

/** `promise`, or a rejection with NoAnswer after `ms`. For what a browser fault can leave without any answer (opening IndexedDB). */
export async function inTime<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(new NoAnswer(`${what}: no answer in ${String(ms)} ms`));
		}, ms);
	});
	try {
		return await Promise.race([promise, late]);
	} finally {
		clearTimeout(timer);
	}
}
