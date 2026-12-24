import { toZonedTime } from 'date-fns-tz';
import { and, asc, eq } from 'drizzle-orm';

import { statementAttribute } from '@/db/attribute-sql';
import { asText, orZero, totalOf } from '@/db/expressions';
import { budgetIncomeLines, budgetLines, budgetYears, emis, splits, statements } from '@/db/schema';
import { summariseActual, type ActualGroup } from '@/lib/budget-actual';
import {
  budgetLineFor,
  canCountAsIncome,
  incomeAmountOf,
  matchesRule,
  resolveLoanOwners,
  type OwnableStatement,
} from '@/lib/budget-rules';
import { pickCurrentYear } from '@/lib/budget-year';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import { buildQueryConditions } from '@/server/helpers';
import { getEmis } from '@/server/helpers/emi';
import { getEmiPaymentsInRange, type ScheduledEmiPayment } from '@/server/helpers/emi-calculations';
import { type PendingIncome } from '@/server/helpers/pending-income';
import { budgetRuleSchema, emptyBudgetRule, type BudgetRule } from '@/types/budget';

type WithParsedRule<T> = Omit<T, 'rule'> & { rule: BudgetRule };

export type BudgetLineRow = WithParsedRule<typeof budgetLines.$inferSelect>;
export type BudgetIncomeLineRow = WithParsedRule<typeof budgetIncomeLines.$inferSelect>;
const parseRule = (value: unknown): BudgetRule => {
  const result = budgetRuleSchema.safeParse(value);
  return result.success ? result.data : emptyBudgetRule;
};

export type ScopedStatement = OwnableStatement & {
  id: string;
  emiId: string | null;
  emiName: string | null;
  installment: number | null;
  createdAt: Date;
  myAmount: number;
  costAmount: number;
};

export const getCurrentYear = instrumentedFunction(
  'getCurrentYear',
  async (db: Database, userId: string, timeZone: string, now: Date = new Date()) =>
    pickCurrentYear(
      await db.select().from(budgetYears).where(eq(budgetYears.userId, userId)),
      now,
      timeZone,
    ) ?? null,
);

export const getYearLines = instrumentedFunction(
  'getYearLines',
  async (db: Database, budgetYearId: string): Promise<BudgetLineRow[]> =>
    (
      await db
        .select()
        .from(budgetLines)
        .where(eq(budgetLines.budgetYearId, budgetYearId))
        .orderBy(asc(budgetLines.position))
    ).map((line) => ({ ...line, rule: parseRule(line.rule) })),
);

export const getYearIncomeLines = instrumentedFunction(
  'getYearIncomeLines',
  async (db: Database, budgetYearId: string): Promise<BudgetIncomeLineRow[]> =>
    (
      await db
        .select()
        .from(budgetIncomeLines)
        .where(eq(budgetIncomeLines.budgetYearId, budgetYearId))
        .orderBy(asc(budgetIncomeLines.position))
    ).map((line) => ({ ...line, rule: parseRule(line.rule) })),
);

export const getStatementsInWindow = instrumentedFunction(
  'getStatementsInWindow',
  async (db: Database, userId: string, start: Date, end: Date): Promise<ScopedStatement[]> => {
    const owed = db
      .select({ statementId: splits.statementId, total: totalOf(splits.amount).as('total') })
      .from(splits)
      .where(eq(splits.userId, userId))
      .groupBy(splits.statementId)
      .as('owed');
    const rows = await db
      .select({
        id: statements.id,
        createdAt: statements.createdAt,
        category: statements.category,
        tags: statements.tags,
        statementKind: statements.statementKind,
        accountId: statements.accountId,
        friendId: statements.friendId,
        amount: statements.amount,
        attributes: statements.additionalAttributes,
        emiName: emis.name,
        owed: orZero(owed.total),
      })
      .from(statements)
      .leftJoin(
        emis,
        and(eq(asText(emis.id), statementAttribute('emiId')), eq(emis.userId, userId)),
      )
      .leftJoin(owed, eq(owed.statementId, statements.id))
      .where(and(...buildQueryConditions(statements, userId, start, end)))
      .orderBy(asc(statements.createdAt), asc(statements.id));

    return rows.map(({ attributes, owed: owedAmount, ...row }) => {
      const amount = Number(row.amount);
      const myAmount = amount - owedAmount;
      return {
        ...row,
        amount,
        emiId: attributes.emiId ?? null,
        installment: attributes.installmentNo ?? null,
        accountRefs: [row.accountId, row.friendId],
        myAmount,
        costAmount: row.statementKind === 'outside_transaction' ? -myAmount : myAmount,
      };
    });
  },
);

export type LineTotals = {
  lineId: string;
  name: string;
  position: number;
  allocationKind: BudgetLineRow['allocationKind'];
  allocationAmount: number;
  discretionary: boolean;
  closed: boolean;
  actual: number;
  matchedCount: number;
};

export const summariseIncome = (
  incomeLines: BudgetIncomeLineRow[],
  scoped: ScopedStatement[],
  unclaimedIds: ReadonlySet<string>,
  pending: PendingIncome = { salary: 0, bonus: 0, payments: 0 },
): {
  waterfall: number;
  earmarked: Map<string, number>;
  pendingWaterfall: number;
  pendingCounted: number;
  pendingByLine: Map<string, number>;
  claimedByLine: Map<string, number>;
  unmatched: ScopedStatement[];
} => {
  const ordered = [...incomeLines].sort((a, b) => a.position - b.position);
  const earmarked = new Map<string, number>();
  let waterfall = 0;
  let pendingWaterfall = 0;
  let pendingCounted = 0;
  const pendingByLine = new Map<string, number>();
  const claimedByLine = new Map<string, number>();
  const unmatched: ScopedStatement[] = [];

  const pendingAmountFor = (source: BudgetIncomeLineRow['source']): number | null => {
    if (source === 'pending_salary') {
      return pending.salary;
    }
    return source === 'pending_bonus' ? pending.bonus : null;
  };
  for (const line of ordered) {
    const amount = pendingAmountFor(line.source);
    if (amount === null || amount === 0) {
      continue;
    }
    pendingByLine.set(line.id, amount);
    if (line.destination === 'excluded') {
      continue;
    }
    pendingCounted += amount;
    if (line.destination === 'waterfall') {
      pendingWaterfall += amount;
      continue;
    }
    if (line.destinationLineId !== null) {
      earmarked.set(line.destinationLineId, (earmarked.get(line.destinationLineId) ?? 0) + amount);
    }
  }

  for (const statement of scoped) {
    if (!canCountAsIncome(statement) || !unclaimedIds.has(statement.id)) {
      continue;
    }
    const amount = incomeAmountOf(statement);
    const match = ordered.find(
      (line) => line.source === 'statements' && matchesRule(statement, line.rule),
    );
    if (match === undefined) {
      unmatched.push(statement);
      continue;
    }
    claimedByLine.set(match.id, (claimedByLine.get(match.id) ?? 0) + amount);
    if (match.destination === 'excluded') {
      continue;
    }
    if (match.destination === 'waterfall') {
      waterfall += amount;
      continue;
    }
    if (match.destinationLineId !== null) {
      earmarked.set(
        match.destinationLineId,
        (earmarked.get(match.destinationLineId) ?? 0) + amount,
      );
    }
  }

  return {
    waterfall,
    earmarked,
    pendingWaterfall,
    pendingCounted,
    pendingByLine,
    claimedByLine,
    unmatched,
  };
};

export const summariseLines = (
  lines: BudgetLineRow[],
  scoped: ScopedStatement[],
): {
  totals: LineTotals[];
  unclaimed: ScopedStatement[];
  actualsByLine: Record<string, ActualGroup[]>;
} => {
  const ordered = [...lines].sort((a, b) => a.position - b.position);
  const totals: LineTotals[] = ordered.map((line) => ({
    lineId: line.id,
    name: line.name,
    position: line.position,
    allocationKind: line.allocationKind,
    allocationAmount: Number(line.allocationAmount),
    discretionary: line.discretionary,
    closed: line.closed,
    actual: 0,
    matchedCount: 0,
  }));
  const unclaimed: ScopedStatement[] = [];
  const contributors: ScopedStatement[][] = ordered.map(() => []);

  for (const statement of scoped) {
    const index = budgetLineFor(statement, ordered);
    if (index === -1) {
      unclaimed.push(statement);
      continue;
    }
    totals[index].actual += statement.costAmount;
    totals[index].matchedCount += 1;
    contributors[index].push(statement);
  }

  const actualsByLine = Object.fromEntries(
    ordered.map((line, index) => [
      line.id,
      summariseActual(contributors[index], line.allocationKind),
    ]),
  );
  return { totals, unclaimed, actualsByLine };
};

export type CycleRow = {
  cycle: string;
  perLine: Record<string, number>;
  total: number;
};

export const cycleKeyFor = (date: Date, cycleStartDay: number, timeZone: string): string => {
  const shifted = toZonedTime(date, timeZone);
  if (shifted.getDate() < cycleStartDay) {
    shifted.setMonth(shifted.getMonth() - 1);
  }
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
};

export const summariseByCycle = (
  lines: BudgetLineRow[],
  scoped: ScopedStatement[],
  cycleStartDay: number,
  timeZone: string,
): CycleRow[] => {
  const ordered = [...lines].sort((a, b) => a.position - b.position);
  const byCycle = new Map<string, Record<string, number>>();

  for (const statement of scoped) {
    const index = budgetLineFor(statement, ordered);
    if (index === -1) {
      continue;
    }
    const key = cycleKeyFor(statement.createdAt, cycleStartDay, timeZone);
    const row = byCycle.get(key) ?? {};
    row[ordered[index].name] = (row[ordered[index].name] ?? 0) + statement.costAmount;
    byCycle.set(key, row);
  }

  return [...byCycle.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cycle, perLine]) => ({
      cycle,
      perLine,
      total: Object.values(perLine).reduce((sum, value) => sum + value, 0),
    }));
};

export const spentOnDiscretionary = (
  cycle: CycleRow | undefined,
  lines: BudgetLineRow[],
): number => {
  const counted = new Set(
    lines
      .filter((line) => line.discretionary && line.allocationKind === 'monthly')
      .map((line) => line.name),
  );
  return Object.entries(cycle?.perLine ?? {}).reduce(
    (sum, [name, amount]) => (counted.has(name) ? sum + amount : sum),
    0,
  );
};

export type ScheduleTotals = { year: number; toDate: number; remaining: number; overdue: number };

type ScheduleDetails = ScheduleTotals & { pendingPayments: ScheduledEmiPayment[] };

export const scheduleTotalsFrom = (
  payments: Pick<ScheduledEmiPayment, 'status' | 'myShare'>[],
): ScheduleTotals => {
  const shareWhere = (keep: (status: ScheduledEmiPayment['status']) => boolean) =>
    payments
      .filter((payment) => keep(payment.status))
      .reduce((sum, payment) => sum + payment.myShare, 0);
  return {
    year: shareWhere(() => true),
    toDate: shareWhere((status) => status === 'paid'),
    remaining: shareWhere((status) => status !== 'paid'),
    overdue: shareWhere((status) => status === 'missed'),
  };
};

export const getScheduledTotals = instrumentedFunction(
  'getScheduledTotals',
  async (
    db: Database,
    userId: string,
    lines: BudgetLineRow[],
    scoped: ScopedStatement[],
    from: Date,
    to: Date,
    now: Date,
  ): Promise<Map<string, ScheduleDetails>> => {
    const totals = new Map<string, ScheduleDetails>();
    if (lines.length === 0) {
      return totals;
    }

    const emis = await getEmis(db, userId, {
      completed: undefined,
      perPage: 100,
      page: 1,
      accountId: [],
      creditId: [],
    });

    const ownerByEmi = resolveLoanOwners(
      lines.map((line) => ({
        id: line.id,
        rule: line.rule,
        readsSchedule: line.allocationKind === 'schedule',
      })),
      emis,
      scoped,
    );

    for (const line of lines) {
      const payments = emis
        .filter((emi) => ownerByEmi.get(emi.id) === line.id)
        .flatMap((emi) => getEmiPaymentsInRange(emi, emi.creditCardName, from, to, now));
      totals.set(line.id, {
        ...scheduleTotalsFrom(payments),
        pendingPayments: payments.filter(
          (payment) => payment.status !== 'paid' && payment.myShare !== 0,
        ),
      });
    }
    return totals;
  },
);

export type ExpenseLineOption = { id: string; name: string };

export const expenseLineOptions = (lines: BudgetLineRow[]): ExpenseLineOption[] =>
  [...lines]
    .sort((a, b) => a.position - b.position)
    .filter((line) => {
      if (line.allocationKind === 'residual') {
        return false;
      }
      const { statementKinds } = line.rule;
      return statementKinds.length === 0 || statementKinds.includes('expense');
    })
    .map((line) => ({ id: line.id, name: line.name }));
