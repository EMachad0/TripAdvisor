// Written by `./atr fx --save` (platform/lib/siterates.js). Do not edit by hand.

/** The day the rates below were published (YYYY-MM-DD). The Money screens show it beside every conversion. */
export const RATES_DATE = '2026-12-22';

/** R$ per unit of each currency: ECB reference rates, so the bank app shows a slightly different one. */
export const RATES: Readonly<Record<string, number>> = {
	BRL: 1,
	USD: 5.677,
	CNY: 0.8465,
	THB: 0.1665,
	SGD: 4.363,
	KRW: 0.00424,
	JPY: 0.03511,
	HKD: 0.7246,
};
