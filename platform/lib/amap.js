// `atr amap`: find a place's Amap (高德) listing, so answers and China cards link to the listing itself
// (rating, photos, hours, "open in app") instead of a keyword search or a bare pin.
// Uses Amap's Web Service API (POI search 2.0, https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch)
// with the key in AMAP_KEY. Amap only takes the key as a query parameter, so it is read from the environment and
// never printed: error texts are scrubbed of it, and the cache holds results only.
import fs from 'node:fs';
import path from 'node:path';
import { dataRoots } from './paths.js';
import { wgs84ToGcj02 } from './gcj02.js';

const API = 'https://restapi.amap.com/v5/place/text';
export const POIID = /^B[0-9A-Z]{9}$/;

/** The Amap listing link the site uses (platform/lib/render/blocks.js amapHref): opens the app on a phone. */
export const amapListing = (poiid) => `https://uri.amap.com/poidetail?poiid=${encodeURIComponent(poiid)}&src=atr&callnative=1`;

const cacheFile = (opts) => opts.cacheFile || path.join(dataRoots(opts).cache, 'amap.json');
const readCache = (opts) => { try { return JSON.parse(fs.readFileSync(cacheFile(opts), 'utf8')); } catch { return {}; } };
function writeCache(opts, c) { fs.mkdirSync(path.dirname(cacheFile(opts)), { recursive: true }); fs.writeFileSync(cacheFile(opts), JSON.stringify(c, null, 1)); }

/** Metres between two points (haversine); both in the same datum. */
function metres(a, b) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

/**
 * Search Amap for a place. opts: { city, near: { lat, lng } (WGS84), limit = 5, key, fetch, cacheFile, fresh, offline }.
 * `city` is a Chinese city name (西安), citycode or adcode and limits the search to it. `near` biases the search to
 * that point and adds each candidate's distance from it.
 * Returns { query, city?, nokey?, offline?, cached?, candidates: [{ poiid, name, type, address, district, distance_m?, link }], errors: [text] }.
 */
export async function amapSearch(query, opts = {}) {
  const offline = opts.offline ?? (process.env.ATR_OFFLINE === '1');
  const near = opts.near && Number.isFinite(opts.near.lat) && Number.isFinite(opts.near.lng) ? wgs84ToGcj02(opts.near.lat, opts.near.lng) : null;
  const ck = `${opts.city || ''}|${near ? `${near.lat.toFixed(4)},${near.lng.toFixed(4)}` : ''}|${query}`;
  const cache = readCache(opts);
  if (!opts.fresh && cache[ck]) return { ...cache[ck], cached: true };
  const base = { query, ...(opts.city ? { city: opts.city } : {}) };
  if (offline) return { ...base, offline: true, candidates: [], errors: [] };
  const key = opts.key ?? process.env.AMAP_KEY;
  if (!key) return { ...base, nokey: true, candidates: [], errors: [] };
  const scrub = (s) => String(s).split(key).join('***');

  const p = new URLSearchParams({ key, keywords: query, page_size: String(Math.min(opts.limit ?? 5, 25)), page_num: '1' });
  if (opts.city) { p.set('region', opts.city); p.set('city_limit', 'true'); }
  if (near) p.set('location', `${near.lng.toFixed(6)},${near.lat.toFixed(6)}`);
  let body;
  try {
    const res = await (opts.fetch || fetch)(`${API}?${p}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { ...base, candidates: [], errors: [`Amap answered HTTP ${res.status}`] };
    body = await res.json();
  } catch (e) {
    return { ...base, candidates: [], errors: [`Amap: ${scrub(e.cause?.code || e.message)}`] };
  }
  if (String(body.status) !== '1') return { ...base, candidates: [], errors: [`Amap refused the search: ${scrub(body.info || 'unknown error')}${body.infocode ? ` (infocode ${body.infocode})` : ''}`] };

  const candidates = (body.pois || []).filter((x) => POIID.test(x.id || '')).map((x) => {
    const [lng, lat] = String(x.location || '').split(',').map(Number);
    const c = {
      poiid: x.id, name: x.name, type: x.type || '', address: [x.pname, x.cityname, x.adname, x.address].filter((s) => s && typeof s === 'string').join(' '),
      district: [x.cityname, x.adname].filter((s) => s && typeof s === 'string').join(' '), link: amapListing(x.id),
    };
    if (near && Number.isFinite(lat) && Number.isFinite(lng)) c.distance_m = metres(near, { lat, lng });
    return c;
  });
  const result = { ...base, candidates, errors: [] };
  cache[ck] = result;
  writeCache(opts, cache);
  return result;
}

export function formatAmap(r, c = { dim: (s) => s, bold: (s) => s, yellow: (s) => s }) {
  if (r.offline) return `${c.yellow('▲')} ATR_OFFLINE=1: can't search Amap offline.`;
  if (r.nokey) return `${c.yellow('▲')} AMAP_KEY is not set. It is an Amap Web Service key (lbs.amap.com → 控制台 → 应用管理 → 创建新应用 → 添加Key, service platform "Web服务"); put it in the environment as AMAP_KEY.`;
  const L = [];
  if (!r.candidates.length && !r.errors.length) L.push(`0 results for "${r.query}"${r.city ? ` in ${r.city}` : ''}. Try the Chinese name without the branch in brackets, or the brand name plus the street.`);
  r.candidates.forEach((x, i) => L.push(`${c.bold(String(i + 1) + '.')} ${c.bold(x.name)} ${c.dim(`(${x.type || 'POI'})`)}${x.distance_m != null ? c.dim(` · ${x.distance_m} m from the pin`) : ''}\n   amap_poiid: ${x.poiid}\n   ${c.dim(x.address)}\n   ${x.link}`));
  for (const e of r.errors) L.push(c.yellow(`▲ ${e}`));
  if (r.candidates.length) L.push(c.dim('Put the right one in location.amap_poiid (the bare id), and link answers to its listing URL. Do not copy Amap coordinates: they are GCJ-02.'));
  return L.join('\n');
}
