import { expect, test } from 'vitest';

import { fdMaturityValue, previewSale, todaySaleValue } from './investment-sale';

const apple = {
  units: 2,
  invested: 400,
  currentValue: 684,
  currency: 'USD' as const,
  fxRateToInr: 90,
};

test('a dollar sale of a US stock is compared in dollars', () => {
  const preview = previewSale(apple, { amount: 342, units: 1, currency: 'USD' });
  expect(preview?.profit).toBeCloseTo(142);
  expect(preview?.profitPercent).toBeCloseTo(71);
  expect(preview?.valueInr).toBeCloseTo(30_780);
  expect(preview?.oddGapPercent).toBeNull();
});

test('a dollar price typed as rupees is flagged as far from the current price', () => {
  const preview = previewSale(apple, { amount: 342, units: 1, currency: 'INR' });
  expect(preview?.profitPercent).toBeCloseTo(-98.1);
  expect(preview?.oddGapPercent).toBeCloseTo(-98.89, 1);
});

test('nothing is previewed without a usable amount or units', () => {
  expect(previewSale(apple, { amount: 0, units: 1, currency: 'USD' })).toBeNull();
  expect(previewSale(apple, { amount: 100, units: 3, currency: 'USD' })).toBeNull();
});

test('today’s value follows the units and the currency', () => {
  expect(todaySaleValue(apple, { units: 1, currency: 'USD' })).toBeCloseTo(342);
  expect(todaySaleValue(apple, { units: null, currency: 'INR' })).toBeCloseTo(61_560);
  expect(todaySaleValue({ ...apple, fxRateToInr: null }, { units: 1, currency: 'INR' })).toBeNull();
});

test('a fixed deposit compounds quarterly until it matures', () => {
  const from = new Date('2026-01-01T06:30:00.000Z');
  const to = new Date('2027-01-01T12:30:00.000Z');
  expect(fdMaturityValue(100_000, 7, from, to)).toBeCloseTo(107_186, -1);
  expect(fdMaturityValue(100_000, 7, from, new Date('2025-01-01T06:30:00.000Z'))).toBeNull();
  expect(fdMaturityValue(100_000, 7, from, null)).toBeNull();
});
