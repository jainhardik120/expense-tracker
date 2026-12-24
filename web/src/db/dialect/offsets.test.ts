import { describe, expect, it } from 'vitest';

import { offsetChanges } from './offsets';

const MINUTE = 60_000;

describe('offsetChanges', () => {
  it('has a single offset for a zone without daylight saving', () => {
    expect(offsetChanges('Asia/Kolkata').map(({ offset }) => offset / MINUTE)).toEqual([330]);
  });

  it('finds the exact minute the clocks change', () => {
    const changes = offsetChanges('Europe/London');
    expect(changes).toContainEqual({ from: Date.UTC(2026, 2, 29, 1), offset: 60 * MINUTE });
    expect(changes).toContainEqual({ from: Date.UTC(2026, 9, 25, 1), offset: 0 });
  });
});
