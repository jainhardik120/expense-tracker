import { describe, expect, it } from 'vitest';

import {
  type AssignableStatement,
  balanceShiftAt,
  belongsToYear,
  type BudgetWindow,
} from './budget-assignment';

const LAST = 'last';
const NEXT = 'next';
const boundary = new Date('2026-12-24T00:00:00Z');
const windows = new Map<string, BudgetWindow>([
  [LAST, { start: new Date('2025-12-23T00:00:00Z'), end: boundary }],
  [NEXT, { start: boundary, end: new Date('2027-12-24T00:00:00Z') }],
]);

const statement = (day: string, assignedYearId: string | null, costAmount = 100) =>
  ({
    createdAt: new Date(day),
    assignedYearId,
    costAmount,
    amount: costAmount,
    statementKind: 'expense',
    category: 'Transport',
    tags: [],
    accountId: 'account',
    accountRefs: ['account', null],
  }) satisfies AssignableStatement;

const belongs = (row: AssignableStatement, year: string) => {
  const window = windows.get(year);
  return window !== undefined && belongsToYear(row, year, window);
};

describe('belongsToYear', () => {
  it('goes by date until a year is chosen', () => {
    const row = statement('2026-12-29', null);
    expect(belongs(row, LAST)).toBe(false);
    expect(belongs(row, NEXT)).toBe(true);
  });

  it('counts only in the chosen year', () => {
    const row = statement('2026-12-29', LAST);
    expect(belongs(row, LAST)).toBe(true);
    expect(belongs(row, NEXT)).toBe(false);
  });
});

describe('balanceShiftAt', () => {
  it('takes a late payment off the balance the year closed with', () => {
    expect(balanceShiftAt([statement('2026-12-29', LAST)], boundary, windows)).toBe(-100);
  });

  it('gives an early payment for next year back to the closing balance', () => {
    expect(balanceShiftAt([statement('2026-12-20', NEXT)], boundary, windows)).toBe(100);
  });

  it('changes nothing when the date and the year agree or no year is chosen', () => {
    const rows = [
      statement('2026-12-20', LAST),
      statement('2026-12-29', NEXT),
      statement('2026-12-29', null),
      statement('2026-12-29', 'deleted year'),
    ];
    expect(balanceShiftAt(rows, boundary, windows)).toBe(0);
  });
});
