import { describe, expect, it } from 'vitest';

import { EXPENSE_AMOUNT_MESSAGE } from '@/types';

import { type CsvRow, readCsvRow } from './csv-import';

const context = {
  dateFormat: 'dd/MM/yyyy',
  timezone: 'Asia/Kolkata',
  accountIds: new Map([['cash', 'account-1']]),
  friendIds: new Map([['john', 'friend-1']]),
};

const row = (changes: Partial<CsvRow> = {}): CsvRow => ({
  amount: '1,100.50',
  category: 'Food',
  date: '15/03/2024',
  statementKind: 'expense',
  accountName: 'Cash',
  ...changes,
});

describe('readCsvRow', () => {
  it('reads a valid row in the given time zone', () => {
    expect(readCsvRow(row({ tag: 'groceries' }), context)).toEqual({
      errors: [],
      statement: {
        accountId: 'account-1',
        friendId: null,
        amount: '1100.5',
        category: 'Food',
        tags: ['groceries'],
        statementKind: 'expense',
        createdAt: new Date('2024-03-14T18:30:00.000Z'),
      },
    });
  });

  it('reports every problem in a row together', () => {
    const { errors, statement } = readCsvRow(
      row({ amount: '12abc', category: '', date: '2024-03-15', accountName: 'Nowhere' }),
      context,
    );
    expect(statement).toBeNull();
    expect(errors).toEqual([
      '"12abc" is not an amount',
      '"2024-03-15" does not match the date format DD/MM/YYYY',
      'Category is missing',
      'No account is named "Nowhere"',
    ]);
  });

  it('refuses an expense that is not above zero', () => {
    expect(readCsvRow(row({ amount: '-50' }), context).errors).toEqual([EXPENSE_AMOUNT_MESSAGE]);
    expect(
      readCsvRow(row({ amount: '-50', statementKind: 'outside_transaction' }), context).errors,
    ).toEqual([]);
  });

  it('checks who paid for each kind', () => {
    expect(readCsvRow(row({ friendName: 'John' }), context).errors).toHaveLength(1);
    expect(readCsvRow(row({ accountName: '' }), context).errors).toHaveLength(1);
    expect(
      readCsvRow(row({ statementKind: 'friend_transaction', friendName: 'John' }), context).errors,
    ).toEqual([]);
    expect(readCsvRow(row({ statementKind: 'gift' }), context).errors).toEqual([
      '"gift" is not a statement kind',
    ]);
  });
});
