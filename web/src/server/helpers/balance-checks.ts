import { Decimal } from 'decimal.js';
import { asc, eq, lte } from 'drizzle-orm';

import { type balanceCheckSources } from '@/db/enums';
import { nameOrder } from '@/db/expressions';
import { accountBalanceChecks, bankAccount, creditCardAccounts } from '@/db/schema';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';

import { balanceOfAccount } from './account-movements';

const MATCH_TOLERANCE = 0.005;

type BalanceCheck = {
  id: string;
  checkedAt: Date;
  balance: number;
  computed: number;
  difference: number;
  unexplainedSincePrevious: number;
  matches: boolean;
  note: string | null;
  source: (typeof balanceCheckSources)[number];
};

type AccountBalanceStatus = 'unchecked' | 'matched' | 'mismatch';

type AccountBalanceChecks = {
  accountId: string;
  accountName: string;
  isCreditCard: boolean;
  balanceNow: number;
  correctedBalanceNow: number | null;
  status: AccountBalanceStatus;
  latestDifference: number;
  mismatchedChecks: number;
  checks: BalanceCheck[];
};

const matches = (value: Decimal) => value.abs().lessThan(MATCH_TOLERANCE);

export const getBalanceChecks = instrumentedFunction(
  'getBalanceChecks',
  async (db: Database, userId: string): Promise<AccountBalanceChecks[]> => {
    const now = new Date();
    const [accounts, cards, checks] = await Promise.all([
      db
        .select({
          id: bankAccount.id,
          accountName: bankAccount.accountName,
          balanceNow: balanceOfAccount(db, userId, bankAccount.id, (createdAt) =>
            lte(createdAt, now),
          ),
        })
        .from(bankAccount)
        .where(eq(bankAccount.userId, userId))
        .orderBy(nameOrder(bankAccount.accountName)),
      db
        .select({ accountId: creditCardAccounts.accountId })
        .from(creditCardAccounts)
        .innerJoin(bankAccount, eq(bankAccount.id, creditCardAccounts.accountId))
        .where(eq(bankAccount.userId, userId)),
      db
        .select({
          id: accountBalanceChecks.id,
          accountId: accountBalanceChecks.accountId,
          checkedAt: accountBalanceChecks.checkedAt,
          balance: accountBalanceChecks.balance,
          note: accountBalanceChecks.note,
          source: accountBalanceChecks.source,
          computed: balanceOfAccount(db, userId, accountBalanceChecks.accountId, (createdAt) =>
            lte(createdAt, accountBalanceChecks.checkedAt),
          ),
        })
        .from(accountBalanceChecks)
        .innerJoin(bankAccount, eq(bankAccount.id, accountBalanceChecks.accountId))
        .where(eq(accountBalanceChecks.userId, userId))
        .orderBy(asc(accountBalanceChecks.accountId), asc(accountBalanceChecks.checkedAt)),
    ]);
    const cardIds = new Set(cards.map((card) => card.accountId));
    return accounts.map((account) => {
      let previousDifference = new Decimal(0);
      const accountChecks = checks
        .filter((row) => row.accountId === account.id)
        .map((row): BalanceCheck => {
          const balance = new Decimal(row.balance);
          const computed = new Decimal(row.computed);
          const difference = balance.minus(computed).toDecimalPlaces(2);
          const unexplained = difference.minus(previousDifference).toDecimalPlaces(2);
          previousDifference = difference;
          return {
            id: row.id,
            checkedAt: row.checkedAt,
            balance: balance.toNumber(),
            computed: computed.toNumber(),
            difference: difference.toNumber(),
            unexplainedSincePrevious: unexplained.toNumber(),
            matches: matches(difference),
            note: row.note,
            source: row.source,
          };
        });
      const latest = accountChecks.at(-1);
      const balanceNow = new Decimal(account.balanceNow);
      const mismatchedChecks = accountChecks.filter((check) => !check.matches).length;
      let status: AccountBalanceStatus = 'unchecked';
      if (latest !== undefined) {
        status = mismatchedChecks === 0 ? 'matched' : 'mismatch';
      }
      return {
        accountId: account.id,
        accountName: account.accountName,
        isCreditCard: cardIds.has(account.id),
        balanceNow: balanceNow.toNumber(),
        correctedBalanceNow:
          latest === undefined ? null : balanceNow.plus(latest.difference).toNumber(),
        status,
        latestDifference: latest?.difference ?? 0,
        mismatchedChecks,
        checks: accountChecks.toReversed(),
      };
    });
  },
);
