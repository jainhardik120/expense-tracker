import { Decimal } from 'decimal.js';
import { and, eq, sql, inArray, isNotNull, type SQL, type SQLWrapper } from 'drizzle-orm';

import { asPeriodUnit, localPeriodStart, unionAll } from '@/db/dialect';
import { totalOf } from '@/db/expressions';
import { reportBoundaries, selfTransferStatements, splits, statements } from '@/db/schema';
import { isValidTimeZone } from '@/lib/date';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import {
  type StatementKind,
  type DateTruncUnit,
  type AccountTransferSummary,
  type FriendTransferSummary,
  type AggregatedAccountTransferSummary,
  type AggregatedFriendTransferSummary,
  type AccountSummary,
  type FriendSummary,
  type Account,
  type Friend,
} from '@/types';

import { buildQueryConditions } from '.';
import { getAccounts, getFriends } from './account';

type AggregationArguments = {
  db: Pick<Database, 'select'>;
  userId: string;
  periodStart?: (createdAt: SQLWrapper) => SQL<Date>;
  byCategory?: boolean;
  start?: Date;
  end?: Date;
  extraConditions?: SQL[];
};

type AggregatedStatementResult = {
  statementKind?: StatementKind;
  totalAmount: number;
};

const EMPTY_ACCOUNT_SUMMARY: AccountTransferSummary = {
  expenses: 0,
  selfTransfers: 0,
  outsideTransactions: 0,
  friendTransactions: 0,
  totalTransfers: 0,
};

const EMPTY_FRIEND_SUMMARY: FriendTransferSummary = {
  paidByFriend: 0,
  splits: 0,
  friendTransactions: 0,
  totalTransfers: 0,
};

export const getFinalBalanceFromStatements = (
  ...statements: AggregatedStatementResult[]
): AccountTransferSummary => {
  if (statements.length === 0) {
    return { ...EMPTY_ACCOUNT_SUMMARY };
  }
  let expenses = new Decimal(0);
  let outsideTransactions = new Decimal(0);
  let friendTransactions = new Decimal(0);
  let selfTransfers = new Decimal(0);
  for (const statement of statements) {
    switch (statement.statementKind) {
      case 'expense':
        expenses = expenses.plus(statement.totalAmount);
        break;
      case 'outside_transaction':
        outsideTransactions = outsideTransactions.plus(statement.totalAmount);
        break;
      case 'friend_transaction':
        friendTransactions = friendTransactions.plus(statement.totalAmount);
        break;
      case undefined:
        selfTransfers = selfTransfers.plus(statement.totalAmount);
        break;
      case 'self_transfer':
        break;
    }
  }
  return {
    expenses: expenses.toNumber(),
    selfTransfers: selfTransfers.toNumber(),
    outsideTransactions: outsideTransactions.toNumber(),
    friendTransactions: friendTransactions.toNumber(),
    totalTransfers: selfTransfers
      .plus(outsideTransactions)
      .plus(friendTransactions)
      .minus(expenses)
      .toNumber(),
  };
};

export const getFinalBalancesFromFriendStatements = (
  ...statements: AggregatedStatementResult[]
): FriendTransferSummary => {
  if (statements.length === 0) {
    return { ...EMPTY_FRIEND_SUMMARY };
  }
  let expenses = new Decimal(0);
  let friendTransactions = new Decimal(0);
  let splits = new Decimal(0);
  for (const statement of statements) {
    switch (statement.statementKind) {
      case 'expense':
        expenses = expenses.plus(statement.totalAmount);
        break;
      case 'friend_transaction':
        friendTransactions = friendTransactions.plus(statement.totalAmount);
        break;
      case undefined:
        splits = splits.plus(statement.totalAmount);
        break;
      case 'outside_transaction':
      case 'self_transfer':
        break;
    }
  }
  return {
    paidByFriend: expenses.toNumber(),
    splits: splits.toNumber(),
    friendTransactions: friendTransactions.toNumber(),
    totalTransfers: expenses.minus(splits).plus(friendTransactions).toNumber(),
  };
};

const PERIOD_START = 'period_start';

const groupingColumns = (
  { periodStart, byCategory = false }: AggregationArguments,
  createdAt: SQLWrapper,
) => ({
  select: {
    ...(periodStart === undefined ? {} : { periodStart: periodStart(createdAt).as(PERIOD_START) }),
    ...(byCategory ? { category: statements.category } : {}),
  },
  by: [
    ...(periodStart === undefined ? [] : [sql`${sql.identifier(PERIOD_START)}`]),
    ...(byCategory ? [statements.category] : []),
  ],
});

const selfTransfersUnionQuery = (db: Pick<Database, 'select'>, conditions: SQL[]) =>
  unionAll(
    db
      .select({
        accountId: selfTransferStatements.toAccountId,
        createdAt: selfTransferStatements.createdAt,
        amount: sql<number>`${selfTransferStatements.amount}`.mapWith(Number).as('amount'),
      })
      .from(selfTransferStatements)
      .where(and(...conditions)),
    db
      .select({
        accountId: selfTransferStatements.fromAccountId,
        createdAt: selfTransferStatements.createdAt,
        amount: sql<number>`-${selfTransferStatements.amount}`.mapWith(Number).as('amount'),
      })
      .from(selfTransferStatements)
      .where(and(...conditions)),
  ).as('union_query');

const statementConditions = (
  { userId, start, end, extraConditions = [] }: AggregationArguments,
  source: typeof statements | typeof selfTransferStatements = statements,
) => [...buildQueryConditions(source, userId, start, end), ...extraConditions];

const aggregatedStatementsSummary = (input: AggregationArguments) => {
  const grouping = groupingColumns(input, statements.createdAt);
  return input.db
    .select({
      ...grouping.select,
      accountId: statements.accountId,
      statementKind: statements.statementKind,
      totalAmount: totalOf(statements.amount),
    })
    .from(statements)
    .where(and(...statementConditions(input)))
    .groupBy(...grouping.by, statements.accountId, statements.statementKind)
    .orderBy(...grouping.by, statements.accountId, statements.statementKind);
};

const aggregatedFriendsData = (input: AggregationArguments) => {
  const grouping = groupingColumns(input, statements.createdAt);
  return input.db
    .select({
      ...grouping.select,
      friendId: statements.friendId,
      statementKind: statements.statementKind,
      totalAmount: totalOf(statements.amount),
    })
    .from(statements)
    .where(
      and(
        ...statementConditions(input),
        inArray(statements.statementKind, ['friend_transaction', 'expense']),
        isNotNull(statements.friendId),
      ),
    )
    .groupBy(...grouping.by, statements.friendId, statements.statementKind)
    .orderBy(...grouping.by, statements.friendId, statements.statementKind);
};

const aggregatedSplitsData = (input: AggregationArguments) => {
  const grouping = groupingColumns(input, statements.createdAt);
  return input.db
    .select({
      ...grouping.select,
      friendId: splits.friendId,
      totalAmount: totalOf(splits.amount),
    })
    .from(splits)
    .innerJoin(statements, eq(splits.statementId, statements.id))
    .where(and(eq(splits.userId, input.userId), ...statementConditions(input)))
    .groupBy(...grouping.by, splits.friendId);
};

const aggregatedSelfTransfersData = (input: AggregationArguments) => {
  const unionQuery = selfTransfersUnionQuery(
    input.db,
    statementConditions(input, selfTransferStatements),
  );
  const grouping = groupingColumns(input, unionQuery.createdAt);
  return input.db
    .select({
      ...grouping.select,
      accountId: unionQuery.accountId,
      totalAmount: totalOf(unionQuery.amount),
    })
    .from(unionQuery)
    .groupBy(...grouping.by, unionQuery.accountId)
    .orderBy(...grouping.by, unionQuery.accountId);
};

const getTransfersSummary = instrumentedFunction(
  'getTransfersSummary',
  async (
    db: Database,
    userId: string,
    start?: Date,
    end?: Date,
  ): Promise<(AccountTransferSummary & { accountId: string })[]> => {
    const expenses = await aggregatedStatementsSummary({ db, userId, start, end });
    const selfTransfers = await aggregatedSelfTransfersData({ db, userId, start, end });
    const uniqueAccounts = Array.from(
      new Set([
        ...expenses.map((exp) => exp.accountId).filter((id) => id !== null),
        ...selfTransfers.map((exp) => exp.accountId),
      ]),
    );
    return uniqueAccounts.map((id) => {
      const summary = getFinalBalanceFromStatements(
        ...expenses.filter((exp) => exp.accountId === id),
        ...selfTransfers.filter((exp) => exp.accountId === id),
      );
      return {
        accountId: id,
        ...summary,
      };
    });
  },
);

const friendTransfersSummary = instrumentedFunction(
  'friendTransfersSummary',
  async (
    db: Database,
    userId: string,
    start?: Date,
    end?: Date,
  ): Promise<(FriendTransferSummary & { friendId: string })[]> => {
    const friendTransactions = await aggregatedFriendsData({ db, userId, start, end });
    const friendSplits = await aggregatedSplitsData({ db, userId, start, end });
    const uniqueFriends = Array.from(
      new Set([
        ...friendTransactions.map((exp) => exp.friendId).filter((id) => id !== null),
        ...friendSplits.map((exp) => exp.friendId),
      ]),
    );
    return uniqueFriends.map((id) => {
      const friendSummary = getFinalBalancesFromFriendStatements(
        ...friendTransactions.filter((exp) => exp.friendId === id),
        ...friendSplits.filter((exp) => exp.friendId === id),
      );
      return {
        friendId: id,
        ...friendSummary,
      };
    });
  },
);

export const getAccountsAndStartingBalances = instrumentedFunction(
  'getAccountsAndStartingBalances',
  async (
    db: Database,
    userId: string,
    start?: Date,
  ): Promise<{ account: Account; startingBalance: number }[]> => {
    const accounts = await getAccounts(db, userId);
    let initBalances = accounts.map((account) => {
      return {
        account,
        startingBalance: Number.parseFloat(account.startingBalance),
      };
    });
    if (start !== undefined) {
      const startingBalances = await getTransfersSummary(db, userId, undefined, start);
      const newBalances = initBalances.map((account) => {
        const transfers =
          startingBalances.find((transfer) => transfer.accountId === account.account.id)
            ?.totalTransfers ?? 0;
        return {
          ...account,
          startingBalance: account.startingBalance + transfers,
        };
      });
      initBalances = newBalances;
    }
    return initBalances;
  },
);

export const getAccountsSummaryBetweenDates = instrumentedFunction(
  'getAccountsSummaryBetweenDates',
  async (db: Database, userId: string, start?: Date, end?: Date): Promise<AccountSummary[]> => {
    const accountsWithBalances = await getAccountsAndStartingBalances(db, userId, start);
    const getFinalBalances = await getTransfersSummary(db, userId, start, end);
    return accountsWithBalances.map((account) => {
      const accountSummary = getFinalBalances.find(
        (summary) => summary.accountId === account.account.id,
      ) ?? {
        accountId: account.account.id,
        startingBalance: 0,
        expenses: 0,
        selfTransfers: 0,
        outsideTransactions: 0,
        friendTransactions: 0,
        totalTransfers: 0,
        finalBalance: 0,
      };
      return {
        account: account.account,
        ...accountSummary,
        startingBalance: account.startingBalance,
        finalBalance: account.startingBalance + accountSummary.totalTransfers,
      };
    });
  },
);

export const getFriendsAndStartingBalances = instrumentedFunction(
  'getFriendsAndStartingBalances',
  async (
    db: Database,
    userId: string,
    start?: Date,
  ): Promise<{ friend: Friend; startingBalance: number }[]> => {
    const friends = await getFriends(db, userId);
    let initBalances = friends.map((friend) => {
      return {
        friend: friend,
        startingBalance: 0,
      };
    });
    if (start !== undefined) {
      const startingBalances = await friendTransfersSummary(db, userId, undefined, start);
      const newBalances = initBalances.map((friend) => {
        const transfers =
          startingBalances.find((transfer) => transfer.friendId === friend.friend.id)
            ?.totalTransfers ?? 0;
        return {
          ...friend,
          startingBalance: friend.startingBalance + transfers,
        };
      });
      initBalances = newBalances;
    }
    return initBalances;
  },
);

export const getFriendsSummaryBetweenDates = instrumentedFunction(
  'getFriendsSummaryBetweenDates',
  async (db: Database, userId: string, start?: Date, end?: Date): Promise<FriendSummary[]> => {
    const friendsWithBalances = await getFriendsAndStartingBalances(db, userId, start);
    const getFinalBalances = await friendTransfersSummary(db, userId, start, end);
    return friendsWithBalances.map((friend) => {
      const friendSummary = getFinalBalances.find(
        (summary) => summary.friendId === friend.friend.id,
      ) ?? {
        friendId: friend.friend.id,
        startingBalance: 0,
        paidByFriend: 0,
        splits: 0,
        friendTransactions: 0,
        totalTransfers: 0,
        finalBalance: 0,
      };
      return {
        friend: friend.friend,
        ...friendSummary,
        startingBalance: friend.startingBalance,
        finalBalance: friend.startingBalance + friendSummary.totalTransfers,
      };
    });
  },
);

const defaultAccountSummary = {
  startingBalance: new Decimal(0),
  expenses: new Decimal(0),
  selfTransfers: new Decimal(0),
  outsideTransactions: new Decimal(0),
  friendTransactions: new Decimal(0),
  totalTransfers: new Decimal(0),
  finalBalance: new Decimal(0),
};

const defaultFriendSummary = {
  startingBalance: new Decimal(0),
  paidByFriend: new Decimal(0),
  splits: new Decimal(0),
  friendTransactions: new Decimal(0),
  totalTransfers: new Decimal(0),
  finalBalance: new Decimal(0),
};

export const sumAccountSummaries = (data: AggregatedAccountTransferSummary[]) => {
  const val = data.reduce((acc, cur) => {
    return {
      startingBalance: acc.startingBalance.plus(cur.startingBalance),
      expenses: acc.expenses.plus(cur.expenses),
      selfTransfers: acc.selfTransfers.plus(cur.selfTransfers),
      outsideTransactions: acc.outsideTransactions.plus(cur.outsideTransactions),
      friendTransactions: acc.friendTransactions.plus(cur.friendTransactions),
      totalTransfers: acc.totalTransfers.plus(cur.totalTransfers),
      finalBalance: acc.finalBalance.plus(cur.finalBalance),
    };
  }, defaultAccountSummary);
  return {
    startingBalance: val.startingBalance.toNumber(),
    expenses: val.expenses.toNumber(),
    selfTransfers: val.selfTransfers.toNumber(),
    outsideTransactions: val.outsideTransactions.toNumber(),
    friendTransactions: val.friendTransactions.toNumber(),
    totalTransfers: val.totalTransfers.toNumber(),
    finalBalance: val.finalBalance.toNumber(),
  };
};

export const sumFriendSummaries = (data: AggregatedFriendTransferSummary[]) => {
  const val = data.reduce((acc, cur) => {
    return {
      startingBalance: acc.startingBalance.plus(cur.startingBalance),
      paidByFriend: acc.paidByFriend.plus(cur.paidByFriend),
      splits: acc.splits.plus(cur.splits),
      friendTransactions: acc.friendTransactions.plus(cur.friendTransactions),
      totalTransfers: acc.totalTransfers.plus(cur.totalTransfers),
      finalBalance: acc.finalBalance.plus(cur.finalBalance),
    };
  }, defaultFriendSummary);
  return {
    startingBalance: val.startingBalance.toNumber(),
    paidByFriend: val.paidByFriend.toNumber(),
    splits: val.splits.toNumber(),
    friendTransactions: val.friendTransactions.toNumber(),
    totalTransfers: val.totalTransfers.toNumber(),
    finalBalance: val.finalBalance.toNumber(),
  };
};

type StatementAggregatedData = Awaited<ReturnType<typeof aggregatedStatementsSummary>>[number] & {
  periodStart: Date;
  category: string;
};
type SelfTransferAggregatedData = Awaited<
  ReturnType<typeof aggregatedSelfTransfersData>
>[number] & {
  periodStart: Date;
};
type FriendsAggregatedData = Awaited<ReturnType<typeof aggregatedFriendsData>>[number] & {
  periodStart: Date;
  category: string;
};
type SplitsAggregatedData = Awaited<ReturnType<typeof aggregatedSplitsData>>[number] & {
  periodStart: Date;
  category: string;
};
const withoutAccountBalance = (account: Account): AccountSummary => ({
  account,
  startingBalance: 0,
  expenses: 0,
  selfTransfers: 0,
  outsideTransactions: 0,
  friendTransactions: 0,
  totalTransfers: 0,
  finalBalance: 0,
});

const withoutFriendBalance = (friend: Friend): FriendSummary => ({
  friend,
  startingBalance: 0,
  paidByFriend: 0,
  splits: 0,
  friendTransactions: 0,
  totalTransfers: 0,
  finalBalance: 0,
});

export const getRawDataForAggregation = instrumentedFunction(
  'getRawDataForAggregation',
  async (
    db: Database,
    userId: string,
    aggregateBy: DateTruncUnit,
    timezone: string,
    start?: Date,
    end?: Date,
    statementScope?: SQL,
  ) => {
    const withBalances = statementScope === undefined;
    const params = {
      db: db,
      userId: userId,
      start: start,
      end: end,
    };
    if (!isValidTimeZone(timezone)) {
      throw new Error('Invalid time zone');
    }
    const periodStart = (createdAt: SQLWrapper) =>
      localPeriodStart(createdAt, asPeriodUnit(aggregateBy), timezone);
    const statementParams = {
      ...params,
      periodStart,
      byCategory: true,
      extraConditions: statementScope === undefined ? [] : [statementScope],
    };
    const selfTransferParams = { ...params, periodStart };
    const statementData = (await aggregatedStatementsSummary(
      statementParams,
    )) as StatementAggregatedData[];
    const selfTransferData = withBalances
      ? ((await aggregatedSelfTransfersData(selfTransferParams)) as SelfTransferAggregatedData[])
      : [];
    const friendsData = (await aggregatedFriendsData(statementParams)) as FriendsAggregatedData[];
    const splitsData = (await aggregatedSplitsData(statementParams)) as SplitsAggregatedData[];
    const startingBalances = withBalances
      ? await getAccountsSummaryBetweenDates(db, userId, start, end)
      : (await getAccounts(db, userId)).map(withoutAccountBalance);
    const startingFriendsBalances = withBalances
      ? await getFriendsSummaryBetweenDates(db, userId, start, end)
      : (await getFriends(db, userId)).map(withoutFriendBalance);
    return {
      accountsSummary: startingBalances,
      friendsSummary: startingFriendsBalances,
      statementData,
      friendsData,
      splitsData,
      selfTransferData,
    };
  },
);

const groupRows = <T>(rows: T[], key: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group === undefined) {
      groups.set(k, [row]);
    } else {
      group.push(row);
    }
  }
  return groups;
};

const periodKey = (periodStart: Date | number, id: string | null): string =>
  `${typeof periodStart === 'number' ? periodStart : periodStart.getTime()}|${id ?? '\u0000'}`;

export const processAggregatedData = ({
  accountsSummary,
  friendsSummary,
  statementData,
  friendsData,
  splitsData,
  selfTransferData,
}: {
  accountsSummary: { account: { id: string }; startingBalance: number }[];
  friendsSummary: { friend: { id: string }; startingBalance: number }[];
  statementData: StatementAggregatedData[];
  friendsData: FriendsAggregatedData[];
  splitsData: SplitsAggregatedData[];
  selfTransferData: SelfTransferAggregatedData[];
}) => {
  const uniquePeriodStarts = Array.from(
    new Set([
      ...statementData.map((exp) => exp.periodStart.getTime()),
      ...friendsData.map((exp) => exp.periodStart.getTime()),
      ...splitsData.map((exp) => exp.periodStart.getTime()),
      ...selfTransferData.map((exp) => exp.periodStart.getTime()),
    ]),
  )
    .map((timestamp) => new Date(timestamp))
    .toSorted((a, b) => a.getTime() - b.getTime());
  const uniqueCategories = Array.from(
    new Set([
      ...statementData.map((exp) => exp.category),
      ...friendsData.map((exp) => exp.category),
      ...splitsData.map((exp) => exp.category),
    ]),
  );
  const lastPeriodBalances: Record<string, number> = {};
  for (const account of accountsSummary) {
    lastPeriodBalances[account.account.id] = account.startingBalance;
  }
  for (const friend of friendsSummary) {
    lastPeriodBalances[friend.friend.id] = friend.startingBalance;
  }
  const statementsByAccount = groupRows(statementData, (exp) =>
    periodKey(exp.periodStart, exp.accountId),
  );
  const transfersByAccount = groupRows(selfTransferData, (exp) =>
    periodKey(exp.periodStart, exp.accountId),
  );
  const friendRowsByFriend = groupRows(friendsData, (exp) =>
    periodKey(exp.periodStart, exp.friendId),
  );
  const splitsByFriend = groupRows(splitsData, (exp) => periodKey(exp.periodStart, exp.friendId));
  const statementsByCategory = groupRows(statementData, (exp) =>
    periodKey(exp.periodStart, exp.category),
  );
  const friendRowsByCategory = groupRows(friendsData, (exp) =>
    periodKey(exp.periodStart, exp.category),
  );
  const splitsByCategory = groupRows(splitsData, (exp) => periodKey(exp.periodStart, exp.category));
  const periodAggregations = uniquePeriodStarts.map((date, idx) => {
    const time = date.getTime();
    const processedAccountSummary: (AggregatedAccountTransferSummary & { accountId: string })[] =
      [];
    for (const account of accountsSummary) {
      const a = statementsByAccount.get(periodKey(time, account.account.id)) ?? [];
      const b = transfersByAccount.get(periodKey(time, account.account.id)) ?? [];
      const summaryData = getFinalBalanceFromStatements(...a, ...b);
      const startingBalance = lastPeriodBalances[account.account.id];
      const finalBalance = new Decimal(startingBalance).plus(summaryData.totalTransfers).toNumber();
      lastPeriodBalances[account.account.id] = finalBalance;
      processedAccountSummary.push({
        accountId: account.account.id,
        ...summaryData,
        startingBalance,
        finalBalance,
      });
    }
    const processedFriendSummary: (AggregatedFriendTransferSummary & { friendId: string })[] = [];
    for (const friend of friendsSummary) {
      const a = friendRowsByFriend.get(periodKey(time, friend.friend.id)) ?? [];
      const b = splitsByFriend.get(periodKey(time, friend.friend.id)) ?? [];
      const summaryData = getFinalBalancesFromFriendStatements(...a, ...b);
      const startingBalance = lastPeriodBalances[friend.friend.id];
      const finalBalance = new Decimal(startingBalance).plus(summaryData.totalTransfers).toNumber();
      lastPeriodBalances[friend.friend.id] = finalBalance;
      processedFriendSummary.push({
        friendId: friend.friend.id,
        ...summaryData,
        startingBalance,
        finalBalance,
      });
    }
    const totalAccountsSummary = sumAccountSummaries(processedAccountSummary);
    const totalFriendsSummary = sumFriendSummaries(processedFriendSummary);
    const categoryWiseSummary: Record<
      string,
      {
        expenses: number;
        outsideTransactions: number;
      }
    > = {};
    for (const category of uniqueCategories) {
      const filteredStatements = statementsByCategory.get(periodKey(time, category)) ?? [];
      const statementsSummary = getFinalBalanceFromStatements(...filteredStatements);
      const friendsStatements = friendRowsByCategory.get(periodKey(time, category)) ?? [];
      const splitsStatements = splitsByCategory.get(periodKey(time, category)) ?? [];
      const friendsSummary = getFinalBalancesFromFriendStatements(
        ...friendsStatements,
        ...splitsStatements,
      );
      const expense = new Decimal(statementsSummary.expenses)
        .minus(friendsSummary.splits)
        .toNumber();
      categoryWiseSummary[category] = {
        expenses: expense,
        outsideTransactions: statementsSummary.outsideTransactions,
      };
    }
    const periodEndDate =
      idx < uniquePeriodStarts.length - 1
        ? new Date(uniquePeriodStarts[idx + 1].getTime() - 1)
        : new Date();
    return {
      date,
      endDate: periodEndDate,
      accountsSummary: processedAccountSummary,
      friendsSummary: processedFriendSummary,
      totalAccountsSummary,
      totalFriendsSummary,
      totalExpenses: new Decimal(totalAccountsSummary.expenses)
        .plus(totalFriendsSummary.paidByFriend)
        .minus(totalFriendsSummary.splits)
        .toNumber(),
      categoryWiseSummary,
    };
  });
  const categoryWiseTotals = periodAggregations.reduce<Record<string, number>>((acc, cur) => {
    for (const category in cur.categoryWiseSummary) {
      acc[category] = new Decimal(acc[category] ?? 0)
        .plus(cur.categoryWiseSummary[category].expenses)
        .toNumber();
    }
    return acc;
  }, {});
  return {
    periodAggregations,
    categoryWiseTotals,
  };
};

const SPACE = sql` `;

const bucketStart = (createdAt: SQLWrapper, startsNewestFirst: number[]) => {
  const branches = startsNewestFirst.map((time) => {
    const start = sql.param(new Date(time), statements.createdAt);
    return sql`WHEN ${createdAt} >= ${start} THEN ${start}`;
  });
  return sql<Date>`CASE ${sql.join(branches, SPACE)} END`.mapWith(statements.createdAt);
};

export const getRawDataForCustomAggregation = instrumentedFunction(
  'getRawDataForCustomAggregation',
  async (db: Database, userId: string) => {
    const boundaries = await db
      .select({ boundary: reportBoundaries.boundaryDate })
      .from(reportBoundaries)
      .where(eq(reportBoundaries.userId, userId));
    const times = [0, Date.now(), ...boundaries.map(({ boundary }) => boundary.getTime())];
    const starts = [...new Set(times)].sort((left, right) => right - left);
    const [end] = starts;
    const start = 0;
    const statementParams = {
      db,
      userId,
      start: new Date(start),
      end: new Date(end),
      periodStart: (createdAt: SQLWrapper) => bucketStart(createdAt, starts),
      byCategory: true,
    };
    const selfTransferParams = { ...statementParams, byCategory: false };
    const statementData = (await aggregatedStatementsSummary(
      statementParams,
    )) as StatementAggregatedData[];
    const selfTransferData = (await aggregatedSelfTransfersData(
      selfTransferParams,
    )) as SelfTransferAggregatedData[];
    const friendsData = (await aggregatedFriendsData(statementParams)) as FriendsAggregatedData[];
    const splitsData = (await aggregatedSplitsData(statementParams)) as SplitsAggregatedData[];
    return {
      statementData,
      selfTransferData,
      friendsData,
      splitsData,
    };
  },
);

export const getNetBalance = instrumentedFunction(
  'getNetBalance',
  async (db: Database, userId: string, end?: Date) => {
    const [accounts, friends] = await Promise.all([
      getAccountsSummaryBetweenDates(db, userId, undefined, end),
      getFriendsSummaryBetweenDates(db, userId, undefined, end),
    ]);
    const inAccounts = accounts.reduce((sum, account) => sum + account.finalBalance, 0);
    const owedToFriends = friends.reduce((sum, friend) => sum + friend.finalBalance, 0);
    return { inAccounts, owedToFriends, net: inAccounts - owedToFriends };
  },
);
