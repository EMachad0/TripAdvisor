// The exchange rates the site converts with (Money, the booking check, a booking with no R$ price). They are a file
// in the repo, packages/shared/src/trip/rates.ts, so the app and the Convex functions carry the same table and the
// phone needs no network for a conversion. `./atr fx --save` rewrites the file; it goes live with the next deploy.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getRate } from './fx.js';
import { ROOT } from './paths.js';

export const RATES_FILE = path.join(ROOT, 'packages/shared/src/trip/rates.ts');

/** The rates file as it is now: { date, rates }. */
export async function readSiteRates(file = RATES_FILE) {
  const m = await import(`${pathToFileURL(file).href}?t=${fs.statSync(file).mtimeMs}`);
  return { date: m.RATES_DATE, rates: { ...m.RATES } };
}

/** The file with new values in it: only the date and the table change. */
export function withRates(source, { date, rates }) {
  const table = Object.entries(rates).map(([cur, rate]) => `\t${cur}: ${rate},\n`).join('');
  return source
    .replace(/(RATES_DATE = ')[^']*(')/, `$1${date}$2`)
    .replace(/(RATES: [^=]*= \{\n)[^}]*(\};)/, `$1${table}$2`);
}

/**
 * Fetch today's rate of every currency in the file and write them. All or nothing: a currency that cannot be
 * fetched throws and the file stays as it was. The date is the oldest of the rates' own dates.
 */
export async function saveSiteRates({ file = RATES_FILE, rate = getRate } = {}) {
  const before = await readSiteRates(file);
  const rates = {};
  const dates = [];
  for (const cur of Object.keys(before.rates)) {
    if (cur === 'BRL') { rates.BRL = 1; continue; }
    const r = await rate(cur);
    rates[cur] = r.rate;
    dates.push(r.date);
  }
  const after = { date: dates.sort()[0], rates };
  fs.writeFileSync(file, withRates(fs.readFileSync(file, 'utf8'), after));
  return { before, after };
}

/** How far the site's rate is from `rate`, as a share (0.15 = 15%); null for a currency the site does not have. */
export const drift = (site, cur, rate) => (site.rates[cur] ? Math.abs(site.rates[cur] - rate) / rate : null);
