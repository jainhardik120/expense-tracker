import { TRPCError } from '@trpc/server';
import {
  and,
  eq,
  sql,
  inArray,
  gte,
  lt,
  ne,
  asc,
  desc,
  or,
  type SQL,
  type SQLWrapper,
  count,
  countDistinct,
  isNotNull,
} from 'drizzle-orm';
import { type z } from 'zod';

import type { StatementAttributes } from '@/db/attributes';
import {
  alias,
  type AnyColumn,
  emptyList,
  expandList,
  expandValues,
  listOverlaps,
  localDay,
  unionAll,
} from '@/db/dialect';
import { constant, nameOrder, nothing, orZero, totalOf } from '@/db/expressions';
import {
  bankAccount,
  friendsProfiles,
  selfTransferStatements,
  splits,
  statements,
} from '@/db/schema';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import { matchesNumberFilter, parseNumberFilter, type NumberFilter } from '@/lib/number-filter';
import {
  type StatementSort,
  type StatementKind,
  type accountFriendStatementsParserSchema,
  type SelfTransferStatement,
  type Statement,
  parseStatementSort,
  type statementParserSchema,
  type createStatementSchema,
  statementIssue,
} from '@/types';

import { buildQueryConditions } from '.';
import { assertOwnsAccountsAndFriends } from './account';
import { lineScopeCondition, resolveLineScope, type LineScope } from './budget-line-filter';
import {
  getAccountsAndStartingBalances,
  getFinalBalanceFromStatements,
  getFinalBalancesFromFriendStatements,
  getFriendsAndStartingBalances,
} from './summary';

export const getStatementAmountAndSplits = instrumentedFunction(
  'getStatementAmountAndSplits',
  async (db: Database, userId: string, statementId: string, exceptSplitId?: string) => {
    const statementResult = await db
      .select({ amount: statements.amount, kind: statements.statementKind })
      .from(statements)
      .where(and(eq(statements.id, statementId), eq(statements.userId, userId)));
    if (statementResult.length === 0) {
      throw new Error('Statement not found');
    }
    const statement = statementResult[0];
    const query = db.select({ sum: totalOf(splits.amount) }).from(splits);
    query.where(
      and(
        eq(splits.userId, userId),
        eq(splits.statementId, statementId),
        exceptSplitId === undefined ? undefined : ne(splits.id, exceptSplitId),
      ),
    );
    const totalAllocatedResult = await query.then((res) => res[0]);
    return {
      kind: statement.kind,
      statementAmount: Number.parseFloat(statement.amount),
      totalAllocated: totalAllocatedResult.sum,
    };
  },
);

const splitTotalOfStatement = (db: Database, userId: string) => {
  const splitRow = alias(splits, 'split_row');
  const total = db
    .select({ total: totalOf(splitRow.amount) })
    .from(splitRow)
    .where(and(eq(splitRow.statementId, statements.id), eq(splitRow.userId, userId)));
  return sql<number>`${total}`.mapWith(Number);
};

const EVERY_ROW = Number.MAX_SAFE_INTEGER;

const numberFilterCondition = (
  value: SQL | SQL.Aliased | AnyColumn,
  { operator, values }: NumberFilter,
) => {
  const [first, second] = values;
  switch (operator) {
    case 'gt':
      return sql`${value} > ${first}`;
    case 'gte':
      return sql`${value} >= ${first}`;
    case 'lt':
      return sql`${value} < ${first}`;
    case 'lte':
      return sql`${value} <= ${first}`;
    case 'eq':
      return sql`${value} = ${first}`;
    case 'ne':
      return sql`${value} <> ${first}`;
    case 'between':
      return sql`${value} BETWEEN ${first} AND ${second}`;
    case 'nonzero':
      return sql`${value} <> 0`;
    case 'zero':
    default:
      return sql`${value} = 0`;
  }
};

export const splitTotalsByStatement = (db: Database, userId: string, statementIds?: string[]) =>
  db.$with('split_totals').as(
    db
      .select({
        statementId: splits.statementId,
        total: totalOf(splits.amount).as('total'),
      })
      .from(splits)
      .where(
        and(
          eq(splits.userId, userId),
          statementIds === undefined ? undefined : inArray(splits.statementId, statementIds),
        ),
      )
      .groupBy(splits.statementId),
  );

const generateStatementUnionDetailedQuery = (db: Database, userId: string) => {
  const fromAccount = alias(bankAccount, 'from_account');
  const toAccount = alias(bankAccount, 'to_account');
  const splitTotals = splitTotalsByStatement(db, userId);
  const statementQuery = db
    .with(splitTotals)
    .select({
      id: statements.id,
      createdAt: statements.createdAt,
      amount: statements.amount,
      taxableAmount: statements.taxableAmount,
      accountName: bankAccount.accountName,
      friendName: friendsProfiles.name,
      userId: statements.userId,
      splitAmount: orZero(splitTotals.total).as('split_amount'),
      accountId: statements.accountId,
      friendId: statements.friendId,
      category: statements.category,
      tags: statements.tags,
      statementKind: statements.statementKind,
      additionalAttributes: statements.additionalAttributes,
      type: constant<string>('statement').as('type'),
      fromAccount: nothing().as('from_account'),
      toAccount: nothing().as('to_account'),
      fromAccountId: nothing().as('from_account_id'),
      toAccountId: nothing().as('to_account_id'),
    })
    .from(statements)
    .leftJoin(bankAccount, eq(bankAccount.id, statements.accountId))
    .leftJoin(friendsProfiles, eq(friendsProfiles.id, statements.friendId))
    .leftJoin(splitTotals, eq(splitTotals.statementId, statements.id));
  return unionAll(
    statementQuery.where(eq(statements.userId, userId)),
    db
      .select({
        id: selfTransferStatements.id,
        createdAt: selfTransferStatements.createdAt,
        amount: selfTransferStatements.amount,
        taxableAmount: nothing().as('taxable_amount'),
        accountName: nothing().as('account_name'),
        friendName: nothing().as('friend_name'),
        userId: selfTransferStatements.userId,
        splitAmount: sql<number>`0`.as('split_amount'),
        accountId: nothing().as('account_id'),
        friendId: nothing().as('friend_id'),
        category: sql<string>`NULL`.as('category'),
        tags: emptyList.as('tags'),
        statementKind: constant('self_transfer').as('statement_kind'),
        additionalAttributes: sql<StatementAttributes>`'{}'`.as('additional_attributes'),
        type: constant<string>('self_transfer').as('type'),
        fromAccount: fromAccount.accountName,
        toAccount: toAccount.accountName,
        fromAccountId: selfTransferStatements.fromAccountId,
        toAccountId: selfTransferStatements.toAccountId,
      })
      .from(selfTransferStatements)
      .leftJoin(fromAccount, eq(fromAccount.id, selfTransferStatements.fromAccountId))
      .leftJoin(toAccount, eq(toAccount.id, selfTransferStatements.toAccountId))
      .where(eq(selfTransferStatements.userId, userId)),
  ).as('union_query');
};

const generateStatementUnionOverviewQuery = (db: Database, userId: string) => {
  return unionAll(
    db
      .select({
        id: statements.id,
        createdAt: statements.createdAt,
        userId: statements.userId,
        friendId: statements.friendId,
        statementKind: statements.statementKind,
        type: constant<string>('statement').as('type'),
      })
      .from(statements)
      .where(eq(statements.userId, userId)),
    db
      .select({
        id: selfTransferStatements.id,
        createdAt: selfTransferStatements.createdAt,
        userId: selfTransferStatements.userId,
        friendId: nothing().as('friend_id'),
        statementKind: constant('self_transfer').as('statement_kind'),
        type: constant<string>('self_transfer').as('type'),
      })
      .from(selfTransferStatements)
      .where(eq(selfTransferStatements.userId, userId)),
  ).as('union_query');
};

const sortableColumns = (union: ReturnType<typeof generateStatementUnionDetailedQuery>) => ({
  date: union.createdAt,
  amount: union.amount,
  category: nameOrder(union.category),
});

const getMergedStatementsDetailedRaw = (
  db: Database,
  userId: string,
  account: string[],
  category: string[],
  tags: string[],
  statementKind: StatementKind[],
  sort: StatementSort,
  start?: Date,
  end?: Date,
  split: NumberFilter | null = null,
  lineScope: LineScope = null,
) => {
  const union = generateStatementUnionDetailedQuery(db, userId);
  const conditions: (SQL | undefined)[] = buildQueryConditions(union, userId, start, end);
  if (account.length > 0) {
    const statementIdsWithSplits = db
      .select({ statementId: splits.statementId })
      .from(splits)
      .where(inArray(splits.friendId, account));
    conditions.push(
      or(
        inArray(union.accountId, account),
        inArray(union.fromAccountId, account),
        inArray(union.toAccountId, account),
        inArray(union.friendId, account),
        inArray(union.id, statementIdsWithSplits),
      ),
    );
  }
  if (category.length > 0) {
    conditions.push(inArray(union.category, category));
  }
  if (tags.length > 0) {
    conditions.push(listOverlaps(union.tags, tags));
  }
  if (statementKind.length > 0) {
    conditions.push(inArray(union.statementKind, statementKind));
  }
  if (split !== null) {
    conditions.push(numberFilterCondition(union.splitAmount, split));
  }
  conditions.push(lineScopeCondition(lineScope, union));
  const columns = sortableColumns(union);
  const ordering =
    sort.length > 0
      ? sort.map((entry) =>
          entry.desc
            ? sql`${desc(columns[entry.id])} NULLS FIRST`
            : sql`${asc(columns[entry.id])} NULLS LAST`,
        )
      : [desc(union.createdAt)];
  return db
    .select()
    .from(union)
    .where(and(...conditions))
    .orderBy(...ordering, asc(union.id));
};

export const getMergedStatements = instrumentedFunction(
  'getMergedStatements',
  async (
    db: Database,
    userId: string,
    input: z.infer<typeof statementParserSchema>,
  ): Promise<(Statement | SelfTransferStatement)[]> => {
    const offset = (input.page - 1) * input.perPage;
    const selectQuery = getMergedStatementsDetailedRaw(
      db,
      userId,
      input.account,
      input.category,
      input.tags,
      input.statementKind,
      parseStatementSort(input.sort),
      input.start,
      input.end,
      parseNumberFilter(input.split),
      await resolveLineScope(db, userId, input.line),
    );
    return (await selectQuery.limit(input.perPage).offset(offset))
      .map<Statement | SelfTransferStatement | undefined>((row) => {
        if (row.type === 'statement' && row.statementKind !== 'self_transfer') {
          const value: Statement = {
            id: row.id,
            createdAt: row.createdAt,
            userId: row.userId,
            type: 'statement',
            accountId: row.accountId,
            friendId: row.friendId,
            amount: row.amount,
            taxableAmount: row.taxableAmount,
            category: row.category,
            tags: row.tags,
            statementKind: row.statementKind,
            splitAmount: row.splitAmount,
            accountName: row.accountName,
            friendName: row.friendName,
            additionalAttributes: row.additionalAttributes,
            fromAccountId: null,
            toAccountId: null,
            fromAccount: null,
            toAccount: null,
          };
          return value;
        }
        if (row.fromAccountId !== null && row.toAccountId !== null) {
          const value: SelfTransferStatement = {
            id: row.id,
            createdAt: row.createdAt,
            userId: row.userId,
            type: 'self_transfer',
            amount: row.amount,
            statementKind: 'self_transfer',
            accountId: null,
            friendId: null,
            category: null,
            tags: [],
            splitAmount: 0,
            accountName: null,
            friendName: null,
            additionalAttributes: {},
            fromAccountId: row.fromAccountId,
            toAccountId: row.toAccountId,
            fromAccount: row.fromAccount,
            toAccount: row.toAccount,
          };
          return value;
        }
      })
      .filter((row): row is Statement | SelfTransferStatement => row !== undefined);
  },
);

type CountInput = Omit<z.infer<typeof statementParserSchema>, 'page' | 'perPage'>;

const buildCountConditions = (
  db: Database,
  userId: string,
  input: CountInput,
  lineScope: LineScope,
) => {
  const statementConditions = [];
  const selfTransferStatementConditions = [];
  statementConditions.push(...buildQueryConditions(statements, userId, input.start, input.end));
  selfTransferStatementConditions.push(
    ...buildQueryConditions(selfTransferStatements, userId, input.start, input.end),
  );
  if (input.account.length > 0) {
    const statementIdsWithSplits = db
      .select({ statementId: splits.statementId })
      .from(splits)
      .where(inArray(splits.friendId, input.account));
    statementConditions.push(
      or(
        inArray(statements.accountId, input.account),
        inArray(statements.friendId, input.account),
        inArray(statements.id, statementIdsWithSplits),
      ),
    );
    selfTransferStatementConditions.push(
      or(
        inArray(selfTransferStatements.fromAccountId, input.account),
        inArray(selfTransferStatements.toAccountId, input.account),
      ),
    );
  }
  if (input.statementKind.length > 0) {
    statementConditions.push(inArray(statements.statementKind, input.statementKind));
    if (input.statementKind.findIndex((kind) => kind === 'self_transfer') === -1) {
      selfTransferStatementConditions.push(sql`1 = 0`);
    }
  }
  if (input.category.length > 0) {
    statementConditions.push(inArray(statements.category, input.category));
  }
  if (input.tags.length > 0) {
    statementConditions.push(listOverlaps(statements.tags, input.tags));
  }
  const split = parseNumberFilter(input.split);
  if (split !== null) {
    statementConditions.push(numberFilterCondition(splitTotalOfStatement(db, userId), split));
    if (!matchesNumberFilter(split, 0)) {
      selfTransferStatementConditions.push(sql`1 = 0`);
    }
  }
  if (lineScope !== null) {
    statementConditions.push(lineScopeCondition(lineScope, statements));
    selfTransferStatementConditions.push(sql`1 = 0`);
  }
  return {
    statementConditions,
    selfTransferStatementConditions,
    includeSelfTransfers: input.category.length === 0 && input.tags.length === 0,
  };
};

export const getRowsCount = instrumentedFunction(
  'getRowsCount',
  async (db: Database, userId: string, input: CountInput) => {
    const { statementConditions, selfTransferStatementConditions, includeSelfTransfers } =
      buildCountConditions(db, userId, input, await resolveLineScope(db, userId, input.line));
    const [{ statementCount }] = await db
      .select({ statementCount: count() })
      .from(statements)
      .where(and(...statementConditions));
    let selfTransferStatementCount = 0;
    if (includeSelfTransfers) {
      [{ selfTransferStatementCount }] = await db
        .select({ selfTransferStatementCount: count() })
        .from(selfTransferStatements)
        .where(and(...selfTransferStatementConditions));
    }
    return {
      statementCount,
      selfTransferStatementCount,
    };
  },
);

export const getStatementTimeline = instrumentedFunction(
  'getStatementTimeline',
  async (db: Database, userId: string, input: CountInput, timezone: string) => {
    const { statementConditions, selfTransferStatementConditions, includeSelfTransfers } =
      buildCountConditions(db, userId, input, await resolveLineScope(db, userId, input.line));
    const statementDay = localDay(statements.createdAt, timezone);
    const selfTransferDay = localDay(selfTransferStatements.createdAt, timezone);
    const [statementDays, selfTransferDays] = await Promise.all([
      db
        .select({ date: statementDay, count: count() })
        .from(statements)
        .where(and(...statementConditions))
        .groupBy(sql`1`),
      includeSelfTransfers
        ? db
            .select({ date: selfTransferDay, count: count() })
            .from(selfTransferStatements)
            .where(and(...selfTransferStatementConditions))
            .groupBy(sql`1`)
        : Promise.resolve([]),
    ]);
    const counts = new Map<string, number>();
    for (const row of [...statementDays, ...selfTransferDays]) {
      counts.set(row.date, (counts.get(row.date) ?? 0) + row.count);
    }
    return [...counts.entries()]
      .map(([date, total]) => ({ date, count: total }))
      .sort((left, right) => right.date.localeCompare(left.date));
  },
);

const getChangeForAccount = (accountId: string, statement: Statement | SelfTransferStatement) => {
  if ('accountId' in statement && statement.accountId === accountId) {
    let change = 0;
    if (statement.statementKind === 'expense') {
      change = -1 * Number.parseFloat(statement.amount);
    }
    if (
      statement.statementKind === 'friend_transaction' ||
      statement.statementKind === 'outside_transaction'
    ) {
      change = Number.parseFloat(statement.amount);
    }
    return change;
  }
  if (statement.type === 'self_transfer') {
    if (statement.fromAccountId === accountId) {
      return -1 * Number.parseFloat(statement.amount);
    }
    if (statement.toAccountId === accountId) {
      return Number.parseFloat(statement.amount);
    }
  }
  return 0;
};

const getChangeForFriend = (
  friendId: string,
  statement: Statement | SelfTransferStatement,
  splitTotals: { statementId: string; total: number }[],
) => {
  const splitAmount =
    -1 * (splitTotals.find((split) => split.statementId === statement.id)?.total ?? 0);
  if (
    'friendId' in statement &&
    statement.friendId === friendId &&
    (statement.statementKind === 'expense' || statement.statementKind === 'friend_transaction')
  ) {
    return splitAmount + Number.parseFloat(statement.amount);
  }
  return splitAmount;
};

const getFriendSplitsLimited = instrumentedFunction(
  'getFriendSplitsLimited',
  async (
    db: Database,
    userId: string,
    page: number,
    perPage: number,
    ascending: boolean,
    account: string,
    start?: Date,
    end?: Date,
  ) => {
    const union = generateStatementUnionOverviewQuery(db, userId);
    const conditions: (SQL | undefined)[] = buildQueryConditions(union, userId, start, end);
    if (account.length > 0) {
      const statementIdsWithSplits = db
        .select({ statementId: splits.statementId })
        .from(splits)
        .where(eq(splits.friendId, account));
      conditions.push(
        or(inArray(union.friendId, [account]), inArray(union.id, statementIdsWithSplits)),
      );
    }
    const ordered = db
      .select()
      .from(union)
      .where(and(...conditions))
      .orderBy(ascending ? asc(union.createdAt) : desc(union.createdAt), asc(union.id));
    const selectedStatements = db
      .$with('selected_statements')
      .as(
        ascending
          ? ordered.limit((page - 1) * perPage)
          : ordered.limit(EVERY_ROW).offset(page * perPage),
      );
    return db
      .with(selectedStatements)
      .select({
        friendId: splits.friendId,
        total: totalOf(splits.amount).as('total'),
      })
      .from(splits)
      .where(
        inArray(
          splits.statementId,
          db.select({ id: selectedStatements.id }).from(selectedStatements),
        ),
      )
      .groupBy(splits.friendId);
  },
);

const getStartingBalancesPaginated = instrumentedFunction(
  'getStartingBalancesPaginated',
  async (
    db: Database,
    userId: string,
    input: z.infer<typeof accountFriendStatementsParserSchema>,
    ascending: boolean,
  ) => {
    const accountStartingBalanceBeforeStart = (
      await getAccountsAndStartingBalances(db, userId, input.start)
    ).find((account) => account.account.id === input.account);
    const friendsStartingBalanceBeforeStart = (
      await getFriendsAndStartingBalances(db, userId, input.start)
    ).find((friend) => friend.friend.id === input.account);
    const rawQuery = getMergedStatementsDetailedRaw(
      db,
      userId,
      [input.account],
      [],
      [],
      [],
      ascending ? [{ id: 'date', desc: false }] : [],
      input.start,
      input.end,
    );
    const priorRows = ascending
      ? rawQuery.limit((input.page - 1) * input.perPage)
      : rawQuery.limit(EVERY_ROW).offset(input.page * input.perPage);
    const selectedRows = db.$with('selected_rows').as(priorRows);
    const aggregatedStatementsSummary = await db
      .with(selectedRows)
      .select({
        fromAccountId: selectedRows.fromAccountId,
        toAccountId: selectedRows.toAccountId,
        accountId: selectedRows.accountId,
        friendId: selectedRows.friendId,
        statementKind: selectedRows.statementKind,
        totalAmount: totalOf(selectedRows.amount),
      })
      .from(selectedRows)
      .groupBy(
        selectedRows.statementKind,
        sql`${selectedRows.fromAccountId}`,
        sql`${selectedRows.toAccountId}`,
        selectedRows.accountId,
        selectedRows.friendId,
      );
    if (accountStartingBalanceBeforeStart !== undefined) {
      const accountId = accountStartingBalanceBeforeStart.account.id;
      const statements = aggregatedStatementsSummary.filter(
        (st) => st.accountId === accountId && st.statementKind !== 'self_transfer',
      );
      const selfTransfers = aggregatedStatementsSummary
        .filter(
          (st) =>
            st.statementKind === 'self_transfer' &&
            (st.fromAccountId === accountId || st.toAccountId === accountId),
        )
        .reduce((acc, cur) => {
          if (cur.fromAccountId === accountId) {
            return acc - cur.totalAmount;
          }
          if (cur.toAccountId === accountId) {
            return acc + cur.totalAmount;
          }
          return acc;
        }, 0);
      const transfers = getFinalBalanceFromStatements(...statements, {
        totalAmount: selfTransfers,
      });
      return {
        ...accountStartingBalanceBeforeStart,
        transfers: transfers,
        finalBalance: accountStartingBalanceBeforeStart.startingBalance + transfers.totalTransfers,
      };
    }
    if (friendsStartingBalanceBeforeStart !== undefined) {
      const friendId = friendsStartingBalanceBeforeStart.friend.id;
      const friendSplits = await getFriendSplitsLimited(
        db,
        userId,
        input.page,
        input.perPage,
        ascending,
        input.account,
        input.start,
        input.end,
      );
      const statements = aggregatedStatementsSummary.filter(
        (st) =>
          st.friendId === friendId &&
          (st.statementKind === 'expense' || st.statementKind === 'friend_transaction'),
      );
      const split = friendSplits
        .filter((split) => split.friendId === friendId)
        .reduce((acc, cur) => {
          return acc + cur.total;
        }, 0);
      const transfers = getFinalBalancesFromFriendStatements(...statements, { totalAmount: split });
      return {
        ...friendsStartingBalanceBeforeStart,
        transfers: transfers,
        finalBalance: friendsStartingBalanceBeforeStart.startingBalance + transfers.totalTransfers,
      };
    }
    throw new Error('Invalid input');
  },
);

export const mergeRawStatementsWithSummary = instrumentedFunction(
  'mergeRawStatementsWithSummary',
  async (
    db: Database,
    userId: string,
    mergeWithAccountFriendId: string,
    rawStatements: (Statement | SelfTransferStatement)[],
    input: Omit<z.infer<typeof statementParserSchema>, 'account'>,
    ascending: boolean,
  ) => {
    let splitTotal: {
      statementId: string;
      total: number;
    }[] = [];
    const summary = await getStartingBalancesPaginated(
      db,
      userId,
      { ...input, account: mergeWithAccountFriendId },
      ascending,
    );
    if ('friend' in summary) {
      splitTotal = await db
        .select({
          total: totalOf(splits.amount),
          statementId: splits.statementId,
        })
        .from(splits)
        .where(
          and(
            eq(splits.friendId, mergeWithAccountFriendId),
            inArray(
              splits.statementId,
              rawStatements.map((s) => s.id),
            ),
          ),
        )
        .groupBy(splits.statementId);
    }
    let startingBalance = summary.finalBalance;
    const chronological = ascending ? rawStatements : rawStatements.toReversed();
    const withBalances = chronological.map((statement) => {
      if ('account' in summary && mergeWithAccountFriendId === summary.account.id) {
        const change = getChangeForAccount(mergeWithAccountFriendId, statement);
        startingBalance += change;
        return { ...statement, finalBalance: startingBalance };
      }
      if ('friend' in summary && mergeWithAccountFriendId === summary.friend.id) {
        const change = getChangeForFriend(mergeWithAccountFriendId, statement, splitTotal);
        startingBalance += change;
        return { ...statement, finalBalance: startingBalance };
      }
      return statement;
    });
    return {
      summary,
      statements: ascending ? withBalances : withBalances.toReversed(),
    };
  },
);

type FacetInput = Omit<z.infer<typeof statementParserSchema>, 'page' | 'perPage'>;
type FacetName = 'account' | 'category' | 'tags' | 'statementKind';
export type FacetCount = { value: string; count: number };

const FACET_LEVEL: Record<FacetName, number> = {
  statementKind: 0,
  account: 0,
  category: 1,
  tags: 2,
};

const generateStatementFacetRows = (
  db: Database,
  userId: string,
  input: FacetInput,
  lineScope: LineScope,
) => {
  const split = parseNumberFilter(input.split);
  const union = unionAll(
    db
      .select({
        id: statements.id,
        createdAt: statements.createdAt,
        accountId: statements.accountId,
        friendId: statements.friendId,
        fromAccountId: nothing().as('from_account_id'),
        toAccountId: nothing().as('to_account_id'),
        category: sql<string | null>`${statements.category}`.as('category'),
        tags: statements.tags,
        statementKind: sql<string>`${statements.statementKind}`.as('statement_kind'),
        splitAmount: splitTotalOfStatement(db, userId).as('split_amount'),
        amount: statements.amount,
      })
      .from(statements)
      .where(eq(statements.userId, userId)),
    db
      .select({
        id: selfTransferStatements.id,
        createdAt: selfTransferStatements.createdAt,
        accountId: nothing().as('account_id'),
        friendId: nothing().as('friend_id'),
        fromAccountId: selfTransferStatements.fromAccountId,
        toAccountId: selfTransferStatements.toAccountId,
        category: nothing().as('category'),
        tags: emptyList.as('tags'),
        statementKind: constant<string>('self_transfer').as('statement_kind'),
        splitAmount: sql<number>`0`.as('split_amount'),
        amount: selfTransferStatements.amount,
      })
      .from(selfTransferStatements)
      .where(eq(selfTransferStatements.userId, userId)),
  ).as('union_query');
  return db.$with('facet_rows').as(
    db
      .select()
      .from(union)
      .where(
        and(
          input.start === undefined ? undefined : gte(union.createdAt, input.start),
          input.end === undefined ? undefined : lt(union.createdAt, input.end),
          split === null ? undefined : numberFilterCondition(union.splitAmount, split),
          lineScopeCondition(lineScope, union),
        ),
      ),
  );
};

type FacetRows = ReturnType<typeof generateStatementFacetRows>;

const buildFacetConditions = (
  db: Database,
  rows: FacetRows,
  input: FacetInput,
  facet: FacetName,
) => {
  const applies = (other: FacetName) => FACET_LEVEL[other] < FACET_LEVEL[facet];
  const conditions: SQL<unknown>[] = [];
  if (applies('account') && input.account.length > 0) {
    const statementIdsWithSplits = db
      .select({ statementId: splits.statementId })
      .from(splits)
      .where(inArray(splits.friendId, input.account));
    const accountMatch = or(
      inArray(rows.accountId, input.account),
      inArray(rows.fromAccountId, input.account),
      inArray(rows.toAccountId, input.account),
      inArray(rows.friendId, input.account),
      inArray(rows.id, statementIdsWithSplits),
    );
    if (accountMatch !== undefined) {
      conditions.push(accountMatch);
    }
  }
  if (applies('category') && input.category.length > 0) {
    conditions.push(inArray(rows.category, input.category));
  }
  if (applies('tags') && input.tags.length > 0) {
    conditions.push(listOverlaps(rows.tags, input.tags));
  }
  if (applies('statementKind') && input.statementKind.length > 0) {
    conditions.push(inArray(rows.statementKind, input.statementKind));
  }
  return and(...conditions);
};

export const getStatementFacetCounts = instrumentedFunction(
  'getStatementFacetCounts',
  async (
    db: Database,
    userId: string,
    input: FacetInput,
  ): Promise<Record<FacetName, FacetCount[]>> => {
    const lineScope = await resolveLineScope(db, userId, input.line);
    const rows = generateStatementFacetRows(db, userId, input, lineScope);
    const facetQuery = (facet: FacetName, value: SQLWrapper, from?: SQL, extra?: SQL) => {
      const query = db
        .select({
          facet: constant(facet).as('facet'),
          value: sql<string | null>`${value}`.as('value'),
          count: countDistinct(rows.id).as('count'),
        })
        .from(rows)
        .$dynamic();
      if (from !== undefined) {
        query.crossJoin(from);
      }
      return query
        .where(and(buildFacetConditions(db, rows, input, facet), extra))
        .groupBy(sql`${value}`);
    };
    const tag = expandList(rows.tags, 'tag');
    const reference = expandValues(
      [rows.accountId, rows.fromAccountId, rows.toAccountId, rows.friendId],
      'account_ref',
    );
    const facets = unionAll(
      facetQuery('statementKind', rows.statementKind),
      facetQuery('category', rows.category),
      facetQuery('tags', tag.value, tag.from),
      facetQuery('account', reference.value, reference.from, isNotNull(reference.value)),
    ).as('facets');
    const counted = await db.with(rows).select().from(facets);
    const result: Record<FacetName, FacetCount[]> = {
      statementKind: [],
      category: [],
      tags: [],
      account: [],
    };
    for (const row of counted) {
      if (row.value !== null) {
        result[row.facet].push({ value: row.value, count: Number(row.count) });
      }
    }
    return result;
  },
);

export const asOptionalId = (value: string | null | undefined) =>
  value === undefined || value === null || value === '' ? null : value;

export const assertValidStatement = (entry: Parameters<typeof statementIssue>[0]) => {
  const issue = statementIssue(entry);
  if (issue !== null) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: issue.message });
  }
};

export const prepareLinkedStatement = async (
  db: Database,
  userId: string,
  input: z.infer<typeof createStatementSchema>,
  link: StatementAttributes,
) => {
  const accountId = asOptionalId(input.accountId);
  const friendId = asOptionalId(input.friendId);
  assertValidStatement({ ...input, accountId, friendId });
  await assertOwnsAccountsAndFriends(db, userId, {
    accountIds: [accountId],
    friendIds: [friendId],
  });
  return { userId, ...input, accountId, friendId, additionalAttributes: link };
};
