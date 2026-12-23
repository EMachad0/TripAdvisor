// Embed glue for a place or area page served by the app (no build step; a port of game/public/place.js with the
// timezone helpers of game/lib/trip.js inlined): timezone labels on the answer cards, #answer-<id> opens its card,
// and when the page sits in the app's sheet (?embed=1, <html data-embed="1">) the theme follows the app and Escape
// or the brand link close the sheet. postMessage protocol (plan section 8): {atr:'close'} and {atr:'ready', path}
// (the text is on screen; photos may still be loading) to the parent, {atr:'theme', theme} from it; only same-origin
// messages count. Photos and the map show a sweep of light until they load (place.css); one that fails leaves a quiet
// panel (the map: a line and its pin), not a broken image, and is asked for again when the network comes back. In the
// sheet, a link to another card says it is opening, and that the connection is slow, until the next page is there.

// ---------- game/lib/trip.js: tzLabel, tzSpots ----------
const pad = (n) => String(n).padStart(2, '0');
const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
/** "UTC+8", "UTC−3", "UTC+5:30"; '' when the offset is unknown. */
function tzLabel(off) {
  if (num(off) === null) return '';
  const o = Number(off), a = Math.abs(o), h = Math.floor(a), m = Math.round((a - h) * 60);
  return `UTC${o < 0 ? '−' : '+'}${h}${m ? `:${pad(m)}` : ''}`;
}
const TIME = '(?:(?:[01]?\\d|2[0-3]):[0-5]\\d(?:\\s?[ap]m\\b)?|\\b(?:1[0-2]|0?[1-9])\\s?[ap]m\\b)';
const TIME_RUN = new RegExp(`(?<![\\d:.,])${TIME}(?:\\s?(?:[–—-]|to|and|or|,|, and|, or)\\s?${TIME})*(?!\\d|:\\d)`, 'gi');
/** The index just after each time, or run of times, that has no timezone yet. */
function tzSpots(text) {
  const s = String(text ?? ''), out = [];
  for (const m of s.matchAll(TIME_RUN)) {
    const end = m.index + m[0].length;
    if (!/^\s*\(?(?:UTC|GMT)\b/i.test(s.slice(end))) out.push(end);
  }
  return out;
}

// ---------- game/public/trip.js: watchTimes ----------
/** Writes the timezone (from the nearest data-tz) beside every time in the text under root, now and later. */
function watchTimes(root) {
  const SKIP = new Set(['TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'SCRIPT', 'STYLE', 'TITLE']);
  const mark = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.isConnected) return;
    const walker = document.createTreeWalker(node.nodeType === 1 ? node : el, NodeFilter.SHOW_TEXT);
    const todo = [];
    for (let t = walker.nextNode(); t; t = walker.nextNode()) if (/\d/.test(t.nodeValue)) todo.push(t);
    for (const t of todo) {
      const host = t.parentElement;
      if (!host || SKIP.has(host.tagName) || host.closest('.tz, [contenteditable], textarea')) continue;
      const off = host.closest('[data-tz]')?.dataset.tz;
      const label = off === undefined || off === '' ? '' : tzLabel(off);
      if (!label) continue;
      const text = t.nodeValue;
      const spots = tzSpots(text).filter((at) => !(at === text.length && t.nextSibling?.nodeType === 1 && t.nextSibling.classList.contains('tz')));
      for (const at of spots.reverse()) {
        const tail = t.splitText(at);
        const tag = document.createElement('span');
        tag.className = 'tz'; tag.textContent = label;
        host.insertBefore(tag, tail);
        host.insertBefore(document.createTextNode(' '), tag);
      }
    }
  };
  const obs = new MutationObserver((recs) => {
    obs.disconnect();
    for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) mark(n);
    obs.observe(root, { childList: true, subtree: true });
  });
  mark(root);
  obs.observe(root, { childList: true, subtree: true });
}

// ---------- game/public/place.js ----------
const root = document.documentElement;
const embed = root.dataset.embed === '1';
const qa = document.getElementById('answers');

// The sheet shows its skeleton until this arrives; a module script runs once the HTML is parsed.
if (embed && parent !== window) parent.postMessage({ atr: 'ready', path: location.pathname + location.search }, location.origin);

// Photos and the map: mark each one when it has loaded (or failed), so its loading sweep stops.
for (const img of document.images) {
  const settle = (ok) => {
    img.classList.toggle('is-loaded', ok);
    img.classList.toggle('is-failed', !ok);
    img.closest('.map__frame--static')?.classList.toggle('map__frame--failed', !ok);
  };
  if (img.complete && img.currentSrc !== '') settle(img.naturalWidth > 0);
  else img.classList.add('is-late');
  img.addEventListener('load', () => settle(true));
  img.addEventListener('error', () => settle(false));
}
/** Setting a photo's address again makes the browser ask for it again. */
const retryPhotos = () => {
  if (!navigator.onLine) return;
  for (const img of document.querySelectorAll('img.is-failed')) {
    img.classList.remove('is-failed');
    img.src = img.src;
  }
};
window.addEventListener('online', retryPhotos);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryPhotos(); });

// Answer cards carry their country's UTC offset (data-tz); write it beside every time in them.
if (qa) watchTimes(qa);
// A link to one answer (#answer-<id>) opens its full text.
const target = location.hash.startsWith('#answer-') ? document.getElementById(location.hash.slice(1)) : null;
if (target) { const d = target.querySelector('details'); if (d) d.open = true; target.classList.add('is-target'); }

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  if (e.data?.atr === 'theme') { if (e.data.theme) root.setAttribute('data-theme', e.data.theme); else root.removeAttribute('data-theme'); }
});
if (embed) {
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') parent.postMessage({ atr: 'close' }, location.origin); });
  document.querySelector('.topbar .brand')?.addEventListener('click', (e) => { e.preventDefault(); parent.postMessage({ atr: 'close' }, location.origin); });
  // A link to another card opens in this frame, where the browser shows no progress of its own.
  const note = document.createElement('p');
  note.className = 'atr-opening'; note.setAttribute('role', 'status');
  document.body.append(note);
  let slow;
  const say = (text) => { note.textContent = text; };
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === '_blank' || a.origin !== location.origin || a.pathname === location.pathname) return;
    say('Opening…');
    clearTimeout(slow);
    slow = setTimeout(() => say('The connection is slow. Still opening; tap the link to try again.'), 4000);
  });
  // Back to this page from the next one: it may come out of memory, note and all.
  window.addEventListener('pagehide', () => { clearTimeout(slow); say(''); });
}
