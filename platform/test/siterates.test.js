import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { drift, RATES_FILE, readSiteRates, saveSiteRates } from '../lib/siterates.js';

const copy = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atr-rates-')), 'rates.ts');
  fs.copyFileSync(RATES_FILE, file);
  return file;
};

test('fx --save: every currency of the site gets the new rate, dated by the oldest one', async () => {
  const file = copy();
  const currencies = Object.keys((await readSiteRates(file)).rates);
  const { after } = await saveSiteRates({ file, rate: async (cur) => ({ rate: cur === 'CNY' ? 0.9 : 0.00424, date: cur === 'JPY' ? '2027-01-03' : '2027-01-04' }) });
  const now = await readSiteRates(file);
  assert.deepEqual(now, after);
  assert.deepEqual(Object.keys(now.rates), currencies);
  assert.deepEqual([now.date, now.rates.BRL, now.rates.CNY, now.rates.KRW], ['2027-01-03', 1, 0.9, 0.00424]);
});

test('fx --save: one currency that cannot be fetched leaves the file as it was', async () => {
  const file = copy();
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(saveSiteRates({ file, rate: async (cur) => { if (cur === 'HKD') throw new Error('no rate'); return { rate: 2, date: '2027-01-04' }; } }), /no rate/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('drift: the share between the site rate and the real one', () => {
  const site = { date: '2026-11-01', rates: { CNY: 0.72 } };
  assert.equal(Math.round(drift(site, 'CNY', 0.8465) * 100), 15);
  assert.equal(drift(site, 'EUR', 6), null);
});
