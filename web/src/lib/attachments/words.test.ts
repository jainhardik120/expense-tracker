import { describe, expect, it } from 'vitest';

import { amountInWords } from './words';

describe('amountInWords', () => {
  it('reads rupees with paise', () => {
    expect(
      amountInWords('Amount in Words: Rupees One Hundred Twenty Six and Seven Paisa Only'),
    ).toBeCloseTo(126.07);
    expect(amountInWords('Rupees Eighty Seven and Ninety Three Paisa Only')).toBeCloseTo(87.93);
  });

  it('reads the rupees word after the number', () => {
    expect(
      amountInWords('Amount in One Hundred And Thirty Rupees And Thirty-Seven Paisa Only'),
    ).toBeCloseTo(130.37);
    expect(amountInWords('Five Hundred Rupees Only')).toBe(500);
  });

  it('reads Indian scales', () => {
    expect(amountInWords('Rupees One Thousand Four Hundred Nineteen Only')).toBe(1419);
    expect(amountInWords('Rupees Two Lakh Five Thousand and Ten Only')).toBe(205_010);
  });

  it('ignores text that is not an amount', () => {
    expect(amountInWords('Amount in Words:')).toBeNull();
    expect(amountInWords('Rupees as per the terms below')).toBeNull();
  });
});
