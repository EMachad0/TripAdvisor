import { describe, expect, it } from 'vitest';
import { parseAmount } from './amount.ts';

describe('parseAmount', () => {
	it.each([
		['12.50', 12.5],
		['12,50', 12.5],
		['100,5', 100.5],
		['1234.5', 1234.5],
		['50', 50],
		['12.', 12],
		[',5', 0.5],
		['0.125', 0.125],
		[' 12 000 ', 12000],
	])('reads %j as typed', (text, n) => {
		expect(parseAmount(text)).toBe(n);
	});

	it.each([
		['7.475', 7475],
		['12,000', 12000],
		['1.234.567', 1234567],
		['1.234,50', 1234.5],
		['1,234.50', 1234.5],
	])('reads the thousands in %j', (text, n) => {
		expect(parseAmount(text)).toBe(n);
	});

	it.each(['', 'abc', '12abc', '-5', '1.2.3', '1,2,3', '1.23,4.5', '.', '12.50.10'])(
		'refuses %j',
		(text) => {
			expect(parseAmount(text)).toBeNaN();
		},
	);
});
