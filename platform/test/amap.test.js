// `atr amap`: Amap POI search. No network: fetch is stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from './helpers.js';
import { amapSearch, formatAmap, amapListing } from '../lib/amap.js';
import { amapHref } from '../lib/render/blocks.js';

const KEY = 'k3y-0f-test-0nly';
const ok = (pois) => async () => new Response(JSON.stringify({ status: '1', info: 'OK', infocode: '10000', count: String(pois.length), pois }), { status: 200 });
const poi = (id, name, location) => ({ id, name, type: '住宿服务;旅馆招待所;青年旅舍', pname: '陕西省', cityname: '西安市', adname: '莲湖区', address: '北大街2号金钟大厦', location });

test('amapSearch: listings with their POI id and the link the site uses; the key is sent but never kept', async () => {
  const cacheFile = path.join(tmpDir(), 'amap.json');
  let url;
  const fetch = async (u) => { url = new URL(u); return ok([poi('B0FFG8V7SH', '背包十年青年旅舍(西安钟楼店)', '108.947700,34.261300'), poi('not-an-id', 'x', '1,1')])(); };
  const r = await amapSearch('背包十年青年旅舍', { city: '西安', near: { lat: 34.26285, lng: 108.94298 }, key: KEY, fetch, cacheFile, offline: false });
  assert.equal(url.searchParams.get('key'), KEY);
  assert.equal(url.searchParams.get('region'), '西安');
  assert.equal(url.searchParams.get('city_limit'), 'true');
  assert.match(url.searchParams.get('location'), /^108\.94\d+,34\.26\d+$/, 'the WGS84 pin is sent as GCJ-02');
  assert.equal(r.candidates.length, 1, 'ids that are not Amap POI ids are dropped');
  const [c] = r.candidates;
  assert.equal(c.poiid, 'B0FFG8V7SH');
  assert.equal(c.link, 'https://uri.amap.com/poidetail?poiid=B0FFG8V7SH&src=atr&callnative=1');
  assert.equal(c.link, amapHref({ location: { amap_poiid: 'B0FFG8V7SH' } }), 'same link as the site button');
  assert.ok(c.distance_m < 50, `distance from the pin in metres (${c.distance_m})`);
  assert.ok(!fs.readFileSync(cacheFile, 'utf8').includes(KEY), 'the cache never holds the key');
  const again = await amapSearch('背包十年青年旅舍', { city: '西安', near: { lat: 34.26285, lng: 108.94298 }, key: KEY, fetch: async () => { throw new Error('cached'); }, cacheFile, offline: false });
  assert.equal(again.cached, true);
  assert.match(formatAmap(r), /amap_poiid: B0FFG8V7SH/);
});

test('amapSearch: no key, offline, refusals and network errors say so without leaking the key', async () => {
  const cacheFile = path.join(tmpDir(), 'amap.json');
  const saved = process.env.AMAP_KEY;
  delete process.env.AMAP_KEY;
  try {
    const nokey = await amapSearch('x', { cacheFile, offline: false, fetch: async () => { throw new Error('must not fetch'); } });
    assert.equal(nokey.nokey, true);
    assert.match(formatAmap(nokey), /AMAP_KEY is not set/);
  } finally { if (saved !== undefined) process.env.AMAP_KEY = saved; }
  assert.equal((await amapSearch('x', { cacheFile, offline: true, key: KEY })).offline, true);
  const refused = await amapSearch('y', { cacheFile, offline: false, key: KEY, fetch: async () => new Response(JSON.stringify({ status: '0', info: `INVALID_USER_KEY ${KEY}`, infocode: '10001' })) });
  assert.match(refused.errors[0], /INVALID_USER_KEY \*\*\* \(infocode 10001\)/);
  const down = await amapSearch('z', { cacheFile, offline: false, key: KEY, fetch: async (u) => { throw new Error(`fetch ${u} failed`); } });
  assert.ok(down.errors.length && !down.errors.join(' ').includes(KEY), 'a URL in an error is scrubbed of the key');
  assert.ok(!fs.existsSync(cacheFile) || !/"[yz]"/.test(fs.readFileSync(cacheFile, 'utf8')), 'failed searches are not cached');
  assert.equal(amapListing('B001557EGG'), 'https://uri.amap.com/poidetail?poiid=B001557EGG&src=atr&callnative=1');
});
