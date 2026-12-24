import { expect, test } from 'vitest';

import { daysHeld, heldUnderAYear, todayChange, toSoldHolding } from './investment-holding';

const NOW = new Date('2026-12-24T09:00:00.000Z');

test('counts whole days held and spots holdings under a year old', () => {
  const recent = new Date('2026-11-10T06:30:00.000Z');
  expect(daysHeld(recent, NOW)).toBe(44);
  expect(heldUnderAYear(recent, NOW)).toBe(true);
  expect(heldUnderAYear(new Date('2025-12-01T06:30:00.000Z'), NOW)).toBe(false);
  expect(heldUnderAYear(null, NOW)).toBe(false);
});

test('a sold holding shows only its sold units and what they earned', () => {
  const row = {
    kind: 'stocks' as const,
    code: 'CSCO',
    stockMarket: 'US' as const,
    isRsu: false,
    units: 40.53,
  };
  const position = {
    normalizedKind: 'stocks' as const,
    normalizedStockMarket: 'US' as const,
    instrumentCode: 'CSCO',
    isRsuPosition: false,
    units: '4',
    investedAmountDisplay: 400,
    valuationAmountDisplay: 440,
    isClosedPosition: true,
  };
  const sold = toSoldHolding(row, [
    position,
    { ...position, units: '40.53', isClosedPosition: false },
    { ...position, instrumentCode: 'AAPL' },
  ]);
  expect(sold).toMatchObject({ units: 4, investedAmount: 400, valuationAmount: 440, pnl: 40 });
  expect(sold.pnlPercentage).toBeCloseTo(10);
});

test('today uses the fund estimate until that day’s NAV is published', () => {
  const figures = { others: 3_669.58, fundsAtNav: 1_013.52, fundsEstimate: -1_711.3 };
  const waiting = todayChange({ ...figures, navDay: '2026-12-23', estimateDay: '2026-12-24' });
  expect(waiting.isEstimate).toBe(true);
  expect(waiting.value).toBeCloseTo(1_958.28);
  const published = todayChange({ ...figures, navDay: '2026-12-24', estimateDay: '2026-12-24' });
  expect(published.isEstimate).toBe(false);
  expect(published.value).toBeCloseTo(4_683.1);
});
