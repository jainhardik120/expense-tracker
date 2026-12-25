import { describe, expect, it, vi } from 'vitest';

import { getInvestmentAmountInInr } from './fx';

vi.mock('@/lib/env', () => ({ env: {} }));

const purchase = {
  investmentAmountRaw: '424.62',
  investmentDate: new Date('2026-12-24T06:30:00Z'),
  normalizedKind: 'stocks' as const,
  normalizedStockMarket: 'US' as const,
  usdInrRate: 92.93,
  usdInrHistory: [{ date: new Date('2026-12-24T00:00:00Z'), price: 92.849 }],
};

describe('getInvestmentAmountInInr', () => {
  it('uses the recorded purchase rate for a US stock', () => {
    const result = getInvestmentAmountInInr({ ...purchase, recordedFxRateRaw: '93.3' });
    expect(result.purchaseFxRateToInr).toBeCloseTo(93.3, 4);
    expect(result.amountInr).toBeCloseTo(39_617.05, 2);
    expect(result.currentFxRateToInr).toBeCloseTo(92.93, 4);
  });

  it('falls back to the market rate on the purchase date', () => {
    const result = getInvestmentAmountInInr({ ...purchase, recordedFxRateRaw: null });
    expect(result.purchaseFxRateToInr).toBeCloseTo(92.849, 4);
  });
});
