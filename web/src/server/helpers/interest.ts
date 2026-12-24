import { TRPCError } from '@trpc/server';
import { formatInTimeZone } from 'date-fns-tz';
import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { atomic } from '@/db/atomic';
import { statementAttribute } from '@/db/attribute-sql';
import { expandList, localDay } from '@/db/dialect';
import { accountMovement, lowerCased, nameOrder, totalOf } from '@/db/expressions';
import {
  accountInterestRates,
  bankAccount,
  creditCardAccounts,
  investmentPayments,
  selfTransferStatements,
  statements,
} from '@/db/schema';
import type { Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import {
  buildInterestRows,
  createBalanceLookup,
  type InterestCredit,
  type InterestPeriod,
  type InterestRow,
} from '@/lib/interest';

export type InterestAccount = {
  accountId: string;
  accountName: string;
  rates: { id: string; effectiveFrom: string; annualRate: number }[];
  rows: InterestRow[];
};

const interestCreditFilter = (db: Database) => {
  const tag = expandList(statements.tags, 'tag');
  return or(
    isNotNull(statementAttribute('interestPeriodStart')),
    and(
      or(
        eq(lowerCased(statements.category), 'interest'),
        exists(
          db
            .select({ tag: tag.value })
            .from(tag.from)
            .where(eq(lowerCased(tag.value), 'interest')),
        ),
      ),
      notExists(
        db
          .select({ id: investmentPayments.id })
          .from(investmentPayments)
          .where(eq(investmentPayments.statementId, statements.id)),
      ),
    ),
  );
};

type DayMovement = { accountId: string | null; day: string; amount: number };

const dailyMovements = async (
  db: Database,
  userId: string,
  accountIds: string[],
  timeZone: string,
): Promise<DayMovement[]> => {
  if (accountIds.length === 0) {
    return [];
  }
  const day = sql`${sql.identifier('day')}`;
  const transfersThrough = (
    accountColumn:
      typeof selfTransferStatements.fromAccountId | typeof selfTransferStatements.toAccountId,
    amount: SQL,
  ) =>
    db
      .select({
        accountId: accountColumn,
        day: localDay(selfTransferStatements.createdAt, timeZone).as('day'),
        amount: totalOf(amount),
      })
      .from(selfTransferStatements)
      .where(and(eq(selfTransferStatements.userId, userId), inArray(accountColumn, accountIds)))
      .groupBy(accountColumn, day);
  const [direct, incoming, outgoing] = await Promise.all([
    db
      .select({
        accountId: statements.accountId,
        day: localDay(statements.createdAt, timeZone).as('day'),
        amount: totalOf(accountMovement),
      })
      .from(statements)
      .where(and(eq(statements.userId, userId), inArray(statements.accountId, accountIds)))
      .groupBy(statements.accountId, day),
    transfersThrough(selfTransferStatements.toAccountId, sql`${selfTransferStatements.amount}`),
    transfersThrough(selfTransferStatements.fromAccountId, sql`-${selfTransferStatements.amount}`),
  ]);
  return [...direct, ...incoming, ...outgoing];
};

export const getInterestOverview = instrumentedFunction(
  'getInterestOverview',
  async (db: Database, userId: string, timeZone: string): Promise<InterestAccount[]> => {
    const [accounts, rates, credits] = await Promise.all([
      db
        .select({
          id: bankAccount.id,
          name: bankAccount.accountName,
          startingBalance: bankAccount.startingBalance,
        })
        .from(bankAccount)
        .leftJoin(creditCardAccounts, eq(creditCardAccounts.accountId, bankAccount.id))
        .where(and(eq(bankAccount.userId, userId), isNull(creditCardAccounts.id)))
        .orderBy(nameOrder(bankAccount.accountName)),
      db
        .select()
        .from(accountInterestRates)
        .where(eq(accountInterestRates.userId, userId))
        .orderBy(asc(accountInterestRates.effectiveFrom)),
      db
        .select({
          id: statements.id,
          accountId: statements.accountId,
          amount: statements.amount,
          taxableAmount: statements.taxableAmount,
          creditedOn: localDay(statements.createdAt, timeZone),
          periodStart: statementAttribute('interestPeriodStart'),
          periodEnd: statementAttribute('interestPeriodEnd'),
        })
        .from(statements)
        .where(
          and(
            eq(statements.userId, userId),
            eq(statements.statementKind, 'outside_transaction'),
            gt(statements.amount, '0'),
            interestCreditFilter(db),
          ),
        ),
    ]);

    const todayDay = formatInTimeZone(new Date(), timeZone, 'yyyy-MM-dd');
    const tracked = accounts.filter(
      (account) =>
        rates.some((rate) => rate.accountId === account.id) ||
        credits.some((credit) => credit.accountId === account.id),
    );
    const movements = await dailyMovements(
      db,
      userId,
      tracked.map((account) => account.id),
      timeZone,
    );

    return accounts.map((account) => {
      const accountRates = rates
        .filter((rate) => rate.accountId === account.id)
        .map((rate) => ({
          id: rate.id,
          effectiveFrom: rate.effectiveFrom,
          annualRate: Number(rate.annualRate),
        }));
      const accountCredits: InterestCredit[] = credits
        .filter((credit) => credit.accountId === account.id)
        .map((credit) => ({
          statementId: credit.id,
          creditedOn: credit.creditedOn,
          amount: Number(credit.amount),
          taxableAmount: credit.taxableAmount === null ? null : Number(credit.taxableAmount),
          period:
            credit.periodStart === null || credit.periodEnd === null
              ? null
              : { start: credit.periodStart, end: credit.periodEnd },
        }));
      const balanceOn = createBalanceLookup(
        Number(account.startingBalance),
        movements
          .filter((row) => row.accountId === account.id)
          .map((row) => ({ day: row.day, amount: row.amount })),
      );
      return {
        accountId: account.id,
        accountName: account.name,
        rates: accountRates.toReversed(),
        rows: buildInterestRows({
          credits: accountCredits,
          rates: accountRates,
          balanceOn,
          today: todayDay,
        }),
      };
    });
  },
);

const assertAccount = async (db: Database, userId: string, accountId: string) => {
  const account = await db
    .select({ id: bankAccount.id })
    .from(bankAccount)
    .where(and(eq(bankAccount.id, accountId), eq(bankAccount.userId, userId)))
    .limit(1);
  if (account.length === 0) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Account not found' });
  }
};

export const saveInterestRate = async (
  db: Database,
  userId: string,
  input: { accountId: string; effectiveFrom: string; annualRate: string },
) => {
  await assertAccount(db, userId, input.accountId);
  await db
    .insert(accountInterestRates)
    .values({ userId, ...input })
    .onConflictDoUpdate({
      target: [accountInterestRates.accountId, accountInterestRates.effectiveFrom],
      set: { annualRate: input.annualRate },
    });
};

export const deleteInterestRate = async (db: Database, userId: string, rateId: string) => {
  await db
    .delete(accountInterestRates)
    .where(and(eq(accountInterestRates.id, rateId), eq(accountInterestRates.userId, userId)));
};

export const setInterestPeriods = async (
  db: Database,
  userId: string,
  entries: { statementId: string; period: InterestPeriod | null }[],
) => {
  const statementIds = entries.map((entry) => entry.statementId);
  await atomic(db, userId, async (queue) => {
    const owned = await db
      .select({ id: statements.id, attributes: statements.additionalAttributes })
      .from(statements)
      .where(
        and(
          eq(statements.userId, userId),
          inArray(statements.id, statementIds),
          eq(statements.statementKind, 'outside_transaction'),
          gt(statements.amount, '0'),
        ),
      );
    if (owned.length !== new Set(statementIds).size) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Only incoming outside transactions can be marked as interest',
      });
    }
    const attributesById = new Map(owned.map((row) => [row.id, row.attributes]));
    for (const { statementId, period } of entries) {
      queue(
        db
          .update(statements)
          .set({
            additionalAttributes: {
              ...attributesById.get(statementId),
              interestPeriodStart: period?.start,
              interestPeriodEnd: period?.end,
            },
          })
          .where(and(eq(statements.userId, userId), eq(statements.id, statementId))),
      );
    }
    return () => undefined;
  });
};
