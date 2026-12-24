import { describe, expect, it } from 'vitest';

import { splitLot } from './investment-lots';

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
