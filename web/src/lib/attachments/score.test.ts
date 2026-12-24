import { describe, expect, it } from 'vitest';

import type { AttachmentReading } from '@/db/attributes';

import { pickSuggestion, scoreCandidate, type CandidateFacts } from './score';

const reading: AttachmentReading = {
  amount: 240,
  date: null,
  time: '22:36',
  cardLast4: null,
  reference: null,
  merchant: 'Blinkit',
  capturedAt: '2026-11-15T06:38',
};

const facts = (overrides: Partial<CandidateFacts>): CandidateFacts => ({
  day: '2026-10-04',
  time: '22:14',
  amount: 240,
  text: 'Food Blinkit ICICI Credit',
  cardLast4: null,
  reference: null,
  kind: 'expense',
  paidTogether: false,
  ...overrides,
});

describe('scoreCandidate', () => {
  it('adds amount, time of day and merchant', () => {
    expect(scoreCandidate(facts({}), reading)).toEqual({
      score: 90,
      reasons: ['Same amount', 'Same time of day', 'Blinkit'],
    });
  });

  it('ignores midnight times, which only mean the row has no time', () => {
    expect(scoreCandidate(facts({ time: '00:00' }), reading).reasons).not.toContain(
      'Same time of day',
    );
  });

  it('scores the printed date over the screenshot date and matches debits by size', () => {
    const scored = scoreCandidate(facts({ day: '2026-09-25', amount: -441, time: null }), {
      ...reading,
      amount: 441,
      date: '2026-09-26',
      time: null,
      merchant: 'Swiggy',
    });
    expect(scored.reasons).toEqual(['Same amount', '1 day apart']);
  });

  it('accepts a ledger amount rounded to the rupee', () => {
    expect(
      scoreCandidate(facts({ amount: 1278, time: '14:53' }), {
        ...reading,
        amount: 1278.3,
        time: '15:15',
      }).reasons,
    ).toEqual(['Rounded amount', 'Same time of day', 'Blinkit']);
    expect(
      scoreCandidate(facts({ amount: 120 }), { ...reading, amount: 121 }).reasons,
    ).not.toContain('Rounded amount');
  });

  it('suggests one payment for orders placed together over a same-amount bank charge', () => {
    const wellness = { ...reading, amount: 168, date: '2026-10-18', time: '14:20' };
    const together = scoreCandidate(
      facts({ day: '2026-10-18', time: '14:21', amount: 289, paidTogether: true }),
      wellness,
    );
    const charge = scoreCandidate(
      facts({
        day: '2026-10-17',
        time: '16:05',
        amount: -168,
        text: 'Bank Charges SBI Credit',
        kind: 'outside_transaction',
      }),
      wellness,
    );
    expect(together.reasons).toContain('Paid together with other orders');
    expect(pickSuggestion([together, charge])).toBe(together);
  });

  it('treats a matching UPI reference as decisive', () => {
    expect(
      scoreCandidate(facts({ reference: '500587168386', amount: 1 }), {
        ...reading,
        reference: '500587168386',
      }).score,
    ).toBeGreaterThanOrEqual(100);
  });
});

describe('pickSuggestion', () => {
  it('suggests a clear winner', () => {
    expect(
      pickSuggestion([
        { id: 'a', score: 90, reasons: [] },
        { id: 'b', score: 70, reasons: [] },
      ])?.id,
    ).toBe('a');
  });

  it('suggests nothing when two candidates are close or the best is weak', () => {
    expect(
      pickSuggestion([
        { id: 'a', score: 70, reasons: [] },
        { id: 'b', score: 70, reasons: [] },
      ]),
    ).toBeNull();
    expect(pickSuggestion([{ id: 'a', score: 55, reasons: [] }])).toBeNull();
  });
});
