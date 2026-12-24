import { expect, test } from 'vitest';

import { EXPENSE_AMOUNT_MESSAGE, selfTransferFormSchema, statementIssue } from '.';

const expense = { amount: '120', statementKind: 'expense' as const, accountId: 'a', friendId: '' };

test('an expense needs exactly one payer', () => {
  expect(statementIssue(expense)).toBeNull();
  expect(statementIssue({ ...expense, accountId: '', friendId: 'f' })).toBeNull();
  expect(statementIssue({ ...expense, accountId: '' })?.path).toBe('accountId');
  expect(statementIssue({ ...expense, friendId: 'f' })?.path).toBe('friendId');
});

test('an expense must be above zero but other kinds may be negative', () => {
  expect(statementIssue({ ...expense, amount: '-50' })?.message).toBe(EXPENSE_AMOUNT_MESSAGE);
  expect(statementIssue({ ...expense, amount: '0' })?.path).toBe('amount');
  expect(
    statementIssue({ ...expense, amount: '-50', statementKind: 'outside_transaction' }),
  ).toBeNull();
});

test('a self transfer needs two different accounts', () => {
  const id = '3f8b5a52-6c1e-4a57-9d53-0a3b0f6d2c11';
  const other = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const transfer = { fromAccountId: id, amount: '75', createdAt: new Date() };
  expect(selfTransferFormSchema.safeParse({ ...transfer, toAccountId: other }).success).toBe(true);
  expect(selfTransferFormSchema.safeParse({ ...transfer, toAccountId: id }).success).toBe(false);
});
