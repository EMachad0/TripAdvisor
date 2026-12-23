// The deployed commit, for GET /healthz. It comes from the server's environment and nowhere else: Kit's version name
// is a hash of the sources (scripts/build-version.ts), and `./atr answers publish` and the deploy checks compare this
// value with a commit, so an unknown commit is reported as unknown.

/** The first value that is a full commit sha; null when none is (unset, empty, "unknown", an unexpanded variable). */
export function deployedCommit(...values: (string | undefined)[]): string | null {
	return values.find((v) => v !== undefined && /^[0-9a-f]{40}$/.test(v)) ?? null;
}

/** The commit part of the /healthz answer. */
export function commitReport(sha: string | null): { sha: string | null; shaError?: string } {
	return sha === null
		? { sha, shaError: 'unknown commit: neither GIT_SHA nor SOURCE_COMMIT holds a full sha' }
		: { sha };
}
