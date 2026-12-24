import { isValid, parse } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';

import { statementKinds } from '@/db/enums';
import { EXPENSE_AMOUNT_MESSAGE } from '@/types';

export type CsvRow = {
  amount: string;
  category: string;
  date: string;
  statementKind: string;
  accountName?: string;
  friendName?: string;
  tag?: string;
};

type StatementKind = (typeof statementKinds)[number];

export type CsvStatement = {
  accountId: string | null;
  friendId: string | null;
  amount: string;
  category: string;
  tags: string[];
  statementKind: StatementKind;
  createdAt: Date;
};

export type CsvContext = {
  dateFormat: string;
  timezone: string;
  accountIds: Map<string, string>;
  friendIds: Map<string, string>;
};

const isStatementKind = (value: string): value is StatementKind =>
  statementKinds.some((kind) => kind === value);

const lookUp = (name: string | undefined, ids: Map<string, string>) => {
  const wanted = (name ?? '').trim();
  return { name: wanted, id: ids.get(wanted.toLowerCase()) ?? null };
};

const partyErrors = (kind: StatementKind, hasAccount: boolean, hasFriend: boolean): string[] => {
  if (kind === 'expense' && hasAccount === hasFriend) {
    return [
      hasAccount
        ? 'An expense takes an account or a friend, not both'
        : 'An expense needs an account or a friend',
    ];
  }
  if (kind === 'friend_transaction' && !(hasAccount && hasFriend)) {
    return ['A friend transaction needs both an account and a friend'];
  }
  if (kind === 'outside_transaction' && (hasFriend || !hasAccount)) {
    return ['An outside transaction needs an account and no friend'];
  }
  return [];
};

export const readCsvRow = (
  row: CsvRow,
  { dateFormat, timezone, accountIds, friendIds }: CsvContext,
): { errors: string[]; statement: CsvStatement | null } => {
  const errors: string[] = [];
  const amountText = row.amount.replaceAll(',', '').trim();
  const amount = Number(amountText);
  if (amountText === '' || !Number.isFinite(amount)) {
    errors.push(row.amount === '' ? 'Amount is missing' : `"${row.amount}" is not an amount`);
  }

  const localDate = parse(row.date.trim(), dateFormat, new Date(0));
  if (!isValid(localDate)) {
    errors.push(
      row.date === ''
        ? 'Date is missing'
        : `"${row.date}" does not match the date format ${dateFormat.toUpperCase()}`,
    );
  }

  const category = row.category.trim();
  if (category === '') {
    errors.push('Category is missing');
  }

  const account = lookUp(row.accountName, accountIds);
  const friend = lookUp(row.friendName, friendIds);
  if (account.name !== '' && account.id === null) {
    errors.push(`No account is named "${account.name}"`);
  }
  if (friend.name !== '' && friend.id === null) {
    errors.push(`No friend is named "${friend.name}"`);
  }

  const kind = row.statementKind.trim();
  if (!isStatementKind(kind)) {
    errors.push(`"${kind}" is not a statement kind`);
    return { errors, statement: null };
  }
  if (kind === 'expense' && amount <= 0) {
    errors.push(EXPENSE_AMOUNT_MESSAGE);
  }
  errors.push(...partyErrors(kind, account.name !== '', friend.name !== ''));
  if (errors.length > 0) {
    return { errors, statement: null };
  }

  const tag = (row.tag ?? '').trim();
  return {
    errors: [],
    statement: {
      accountId: account.id,
      friendId: friend.id,
      amount: amount.toString(),
      category,
      tags: tag === '' ? [] : [tag],
      statementKind: kind,
      createdAt: fromZonedTime(localDate, timezone),
    },
  };
};
