import { describe, expect, it } from 'vitest';

import { splitLot, tradeResult } from './investment-lots';

describe('splitLot', () => {
  it('splits an RSU lot at its vest price', () => {
    expect(splitLot({ units: 44.53, cost: 4392.88 }, 4)).toEqual({
      sold: { units: 4, cost: 394.6 },
      left: { units: 40.53, cost: 3998.28 },
    });
  });

  it('keeps the total cost and units when the cost does not divide evenly', () => {
    const { sold, left } = splitLot({ units: 3, cost: 100 }, 1);
    expect(sold).toEqual({ units: 1, cost: 33.33 });
    expect(left).toEqual({ units: 2, cost: 66.67 });
  });

  it('keeps small crypto units exact', () => {
    expect(splitLot({ units: 0.00012345, cost: 1000 }, 0.00002345).left.units).toBeCloseTo(
      0.0001,
      8,
    );
  });
});

describe('tradeResult', () => {
  it('counts bank charges on the sale of shares that were never paid for in cash', () => {
    const result = tradeResult({
      invested: 37_000,
      paid: null,
      closedFor: 41_254.99,
      received: 40_885.73,
    });
    expect(result.fees).toBeCloseTo(369.26, 2);
    expect(result.netResult).toBeCloseTo(3885.73, 2);
    expect(result.feePercentage).toBeCloseTo(0.00895, 5);
  });

  it('adds buying and selling fees together', () => {
    const result = tradeResult({ invested: 1000, paid: 1010, closedFor: 1200, received: 1195 });
    expect(result.fees).toBe(15);
    expect(result.netResult).toBe(185);
  });

  it('keeps buying fees alone for an open holding', () => {
    expect(tradeResult({ invested: 1000, paid: 1010, closedFor: null, received: null })).toEqual({
      fees: 10,
      feePercentage: 0.01,
      netResult: null,
    });
  });

  it('has no fees when nothing is linked', () => {
    expect(
      tradeResult({ invested: 1000, paid: null, closedFor: 1200, received: null }).fees,
    ).toBeNull();
  });
});
