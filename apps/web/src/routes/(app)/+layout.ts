// The app renders in the browser only, and no layout or page of it has a server `load`: one small HTML shell serves
// every screen, the service worker answers it from the device, and moving around never asks the server for anything.
export const ssr = false;
