// Better Auth client for the browser (same origin: /api/auth/* is proxied to the Convex site).
import { convexClient } from '@convex-dev/better-auth/client/plugins';
import { createAuthClient } from 'better-auth/svelte';
import { usernameClient } from 'better-auth/client/plugins';
import { boundedFetch } from './net/patient.ts';

export const authClient = createAuthClient({
	plugins: [usernameClient(), convexClient()],
	// A request that a dead link swallowed ends as a network error, which the auth library retries. Without a limit
	// it waits for ever, and the socket with it: Convex pauses the socket while a token is on its way.
	fetchOptions: { customFetchImpl: boundedFetch },
});
