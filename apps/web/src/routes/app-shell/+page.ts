// The app shell: an empty page that starts the app, which then routes on the address bar. The service worker saves
// this one page with each build and answers every app screen with it (src/service-worker). Public: it holds nothing
// but the build's script names and the public Convex URLs.
export const ssr = false;
