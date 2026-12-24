import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPlacePage, renderPlaceCard, renderAreaCard, md, mdInline } from '../lib/render/index.js';
import { BLOCKS, BLOCK_TYPES } from '../lib/schema/blocks.js';
import { mapLinks } from '../lib/render/blocks.js';
import { wgs84ToGcj02 } from '../lib/gcj02.js';
import { fixturePlace, fixtureCredits } from './helpers.js';

test('markdown subset escapes HTML and neutralises non-http links', () => {
  assert.equal(mdInline('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.doesNotMatch(mdInline('[x](javascript:alert(1))'), /<a /);
  assert.match(mdInline('[ok](https://e.com/a?b=1&c=2)'), /<a href="https:\/\/e.com\/a\?b=1&amp;c=2"/);
  assert.match(mdInline('**b** and *i*'), /<strong>b<\/strong> and <em>i<\/em>/);
  assert.match(md('- a\n- b'), /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.equal(md('a\n\nb'), '<p>a</p>\n<p>b</p>');
});

test('place page escapes content everywhere', () => {
  const p = fixturePlace();
  p.name = 'Evil <img src=x onerror=alert(1)>';
  p.why = '"><script>bad()</script> long enough why text';
  p.blocks.push({ type: 'prose', text: '<b>raw</b> [x](javascript:bad())' });
  p.blocks.push({ type: 'tips', variant: 'insider', items: ['<iframe src=evil>'] });
  const html = renderPlacePage(p, { credits: fixtureCredits() });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script>bad/);
  assert.doesNotMatch(html, /<iframe src=evil/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.match(html, /Evil &lt;img/);
});

test('every block example renders', () => {
  const p = fixturePlace();
  p.blocks = BLOCK_TYPES.map((t) => BLOCKS[t].example);
  const html = renderPlacePage(p, { credits: fixtureCredits(), budgetPerDay: 170 });
  assert.doesNotMatch(html, /block .* failed/);
  for (const cls of ['hero', 'facts', 'hl', 'gallery', 'tl', 'receipt', 'map', 'tips', 'menu', 'vibe', 'pairs', 'weather', 'sources']) assert.match(html, new RegExp(`class="[^"]*\\b${cls}\\b`), cls);
});

test('fixture page: sources footer, credits, deep links, budget share', () => {
  const html = renderPlacePage(fixturePlace(), { credits: fixtureCredits(), budgetPerDay: 170, places: { 'nanxiang-mantou-dian': { id: 'nanxiang-mantou-dian', name: 'Nanxiang', category: 'food' } } });
  assert.match(html, /uri\.amap\.com/);
  assert.doesNotMatch(html, /baidu/i);
  assert.match(html, /CC BY-SA 3\.0/);
  assert.match(html, /Stefan Fussan/);
  assert.match(html, /% of your R\$ 170\/day China budget/);
  assert.match(html, /srcset="media\/tingtao-pond-640\.webp 640w/);
  assert.match(html, /href="\.\.\/nanxiang-mantou-dian\/"/);
  assert.match(html, /pair--missing/); // the-bund does not exist
  assert.match(html, /prefers-color-scheme|atr-theme/);
});

test('the location card copies each address as is on a tap, with no "show the driver" box', () => {
  const p = fixturePlace();
  p.location = { ...p.location, address: '218 Anren St, Huangpu, Shanghai', address_local: '上海市黄浦区安仁街218号 豫园' };
  const html = renderPlacePage(p, { credits: fixtureCredits() });
  assert.doesNotMatch(html, /driver/i);
  assert.match(html, /<button type="button" class="addr addr--local" data-copy="上海市黄浦区安仁街218号 豫园"/);
  assert.match(html, /data-copy="218 Anren St, Huangpu, Shanghai"/);
  assert.match(html, /Amap · DiDi/);
  assert.match(html, /navigator\.clipboard/);
});

test('China gets one map link, Amap: the real listing with amap_poiid, else a name search around the GCJ-02 point', () => {
  const p = fixturePlace();
  assert.deepEqual(mapLinks(p).map((l) => l.label), ['Amap 高德']);
  const amap = (place) => mapLinks(place)[0].href;
  const search = new URL(amap(p));
  assert.equal(search.origin + search.pathname, 'https://uri.amap.com/search');
  assert.equal(search.searchParams.get('keyword'), p.name_local);
  assert.equal(search.searchParams.get('callnative'), '1');
  const [lng, lat] = search.searchParams.get('center').split(',').map(Number);
  const g = wgs84ToGcj02(p.location.lat, p.location.lng);
  assert.ok(Math.abs(lng - g.lng) < 1e-5 && Math.abs(lat - g.lat) < 1e-5, 'center is the GCJ-02 point');
  p.location.amap_poiid = 'B001557EGG';
  assert.deepEqual(mapLinks(p).map((l) => l.label), ['Amap 高德']);
  const [id, pinLat, pinLng, name, address] = amap(p).replace('https://wb.amap.com/?p=', '').split(',');
  assert.deepEqual([id, pinLat, pinLng], ['B001557EGG', g.lat.toFixed(6), g.lng.toFixed(6)]);
  assert.equal(decodeURIComponent(name), p.name_local);
  assert.equal(decodeURIComponent(address), (p.location.address_local || p.location.address).replaceAll(',', ' '));
  const noPin = structuredClone(p);
  delete noPin.location.lat;
  assert.equal(amap(noPin), 'https://uri.amap.com/poidetail?poiid=B001557EGG&src=atr&callnative=1');
  const html = renderPlacePage(p, { credits: fixtureCredits() });
  const links = html.match(/<div class="map__links">([\s\S]*?)<\/div>/)[1];
  assert.equal(links.match(/<a /g).length, 1);
  assert.doesNotMatch(html, /baidu|maps\.apple\.com|google\.com\/maps/i);
  assert.match(html, /use Amap\./);
});

test('other countries keep their map links', () => {
  const p = fixturePlace();
  p.country = 'japan';
  assert.deepEqual(mapLinks(p).map((l) => l.label), ['Google Maps', 'Apple Maps']);
  p.country = 'korea';
  assert.deepEqual(mapLinks(p).map((l) => l.label), ['Naver Map', 'KakaoMap']);
});

test('Amap on Android: the intent href rides on the one Amap link only with amap_poiid, swapped in by the page', () => {
  const p = fixturePlace();
  const amapA = (html) => html.match(/<a[^>]*(?:uri|wb)\.amap\.com[^>]*>/)?.[0];
  assert.equal(mapLinks(p)[0].android, undefined);
  let html = renderPlacePage(p, { credits: fixtureCredits() });
  assert.doesNotMatch(html, /intent:|data-amap-android/);
  p.location.amap_poiid = 'B001557EGG';
  const href = mapLinks(p)[0].android;
  const fallback = mapLinks(p)[0].href;
  assert.match(href, /^intent:\/\/poi\/detail\?poiid=B001557EGG&/);
  assert.ok(href.includes(';scheme=amapuri;'), href);
  assert.ok(href.includes(';package=com.autonavi.minimap;'), href);
  assert.ok(href.includes(`;S.browser_fallback_url=${encodeURIComponent(fallback)};end`), href);
  const g = wgs84ToGcj02(p.location.lat, p.location.lng);
  assert.ok(href.includes(`&lat=${g.lat.toFixed(6)}&lon=${g.lng.toFixed(6)}`), href);
  html = renderPlacePage(p, { credits: fixtureCredits() });
  const a = amapA(html);
  assert.ok(a.includes(`href="${fallback.replaceAll('&', '&amp;')}"`), a);
  assert.ok(a.includes(`data-amap-android="${href.replaceAll('&', '&amp;')}"`), a);
  assert.match(html, /\/Android\/i\.test\(navigator\.userAgent\)/);
});

test('wgs84ToGcj02: Shanghai shifts ~450 m to the known Amap point; outside China unchanged', () => {
  // Lai Lai Xiao Long, 506 Tianjin Rd: WGS-84 from OSM vs the point Amap's own share link gives (31.236125, 121.477126).
  const g = wgs84ToGcj02(31.23811, 121.47264);
  assert.ok(Math.abs(g.lat - 31.2361) < 0.0003, `lat ${g.lat}`);
  assert.ok(Math.abs(g.lng - 121.4771) < 0.0003, `lng ${g.lng}`);
  assert.deepEqual(wgs84ToGcj02(35.6812, 139.7671), { lat: 35.6812, lng: 139.7671 });
});

test('fragment + inline css options', () => {
  const frag = renderPlacePage(fixturePlace(), { fragment: true });
  assert.match(frag, /^<body/);
  const inl = renderPlacePage(fixturePlace(), { inlineCss: true, assetBase: '/a/' });
  assert.match(inl, /<style>/);
  assert.match(inl, /url\("\/a\/fonts\//);
});

test('swipe card and area card', () => {
  const card = renderPlaceCard(fixturePlace(), { credits: fixtureCredits(), href: '/p/yu-garden', isNew: true });
  assert.match(card, /^<a class="atr-card"/);
  assert.match(card, /Book 1 day ahead · passport/);
  assert.match(card, /R\$ 25/);
  assert.match(card, /New/);
  const area = renderAreaCard({ id: 'x', country: 'china', name: 'X <b>', region: 'R', why: 'w', best_for: ['nature'], days_suggested: { min: 2, max: 3 }, cost_level: 'low', winter_note: 'cold', image: 'none' });
  assert.match(area, /X &lt;b&gt;/);
  assert.match(area, /2–3 days/);
});
