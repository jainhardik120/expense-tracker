import { describe, expect, it } from 'vitest';

import { packParams } from './binding';

const marks = (count: number) => Array.from({ length: count }, () => '?').join(', ');

describe('packParams', () => {
  it('stores dates and booleans the way the columns do', () => {
    expect(packParams('? ? ?', [new Date(5), true, undefined]).params).toEqual([5, 1, null]);
  });

  it('reuses repeated values when that is enough', () => {
    const packed = packParams(
      `select '?' where x in (${marks(150)})`,
      Array.from({ length: 150 }, (_, index) => index % 3),
    );
    expect(packed.params).toEqual([0, 1, 2]);
    expect(packed.query).toMatch(/^select '\?' where x in \(\?1, \?2, \?3, \?1/);
  });

  it('sends one list when there are too many different values', () => {
    const values = Array.from({ length: 101 }, (_, index) => `v${index}`);
    const packed = packParams(`x in (${marks(101)})`, values);
    expect(packed.params).toEqual([JSON.stringify(values)]);
    expect(packed.query).toContain('(?1->>100)');
  });
});
