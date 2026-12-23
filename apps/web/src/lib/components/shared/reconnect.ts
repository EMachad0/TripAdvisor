// When something that needed the network is worth trying again: the browser says it is back online, or the traveler
// comes back to the app while online (a link that was there but dead fires no `online` event).
export type Reconnect = 'online' | 'visible';

/** Calls `cb` on every such moment. Returns the unsubscribe. Browser only (call it from an effect). */
export function onReconnect(cb: (why: Reconnect) => void): () => void {
	const online = (): void => {
		cb('online');
	};
	const visible = (): void => {
		if (document.visibilityState === 'visible' && navigator.onLine) cb('visible');
	};
	window.addEventListener('online', online);
	document.addEventListener('visibilitychange', visible);
	return () => {
		window.removeEventListener('online', online);
		document.removeEventListener('visibilitychange', visible);
	};
}
