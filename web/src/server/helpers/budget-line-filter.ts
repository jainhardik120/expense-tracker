import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  not,
  notInArray,
  or,
  type SQL,
  sql,
  type Column as TableColumn,
} from 'drizzle-orm';

import { listOverlaps } from '@/db/dialect';
import { isPresent } from '@/db/expressions';
import { budgetIncomeLines, budgetLines, budgetYears } from '@/db/schema';
import { budgetWindow } from '@/lib/budget-year';
import { getTimezone } from '@/lib/date';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import { getBudgetStatements, getCurrentYear } from '@/server/helpers/budget';
import { budgetRuleSchema, emptyBudgetRule, type BudgetRule } from '@/types/budget';

type Column = TableColumn | SQL | SQL.Aliased;

export type RuleColumns = {
  id: TableColumn;
  createdAt: TableColumn;
  category: Column;
  tags: Column;
  accountId: Column;
  friendId: Column;
  statementKind: Column;
  amount: Column;
};

type LineTarget = {
  broughtIn: string[];
  movedOut: string[];
  start: Date;
  end: Date;
  rule: BudgetRule;
  claimedEarlier: BudgetRule[];
  side: 'spend' | 'income';
};

export type LineScope = { targets: LineTarget[] } | null;

const parseRule = (value: unknown): BudgetRule => {
  const result = budgetRuleSchema.safeParse(value);
  return result.success ? result.data : emptyBudgetRule;
};

const inList = (column: Column, values: string[]) =>
  and(isPresent(column), inArray(sql`${column}`, values));

const ruleMatches = (rule: BudgetRule, columns: RuleColumns): SQL =>
  and(
    rule.categories.length > 0 ? inList(columns.category, rule.categories) : undefined,
    rule.tags.length > 0 ? listOverlaps(columns.tags, rule.tags) : undefined,
    rule.accounts.length > 0
      ? or(inList(columns.accountId, rule.accounts), inList(columns.friendId, rule.accounts))
      : undefined,
    rule.statementKinds.length > 0 ? inList(columns.statementKind, rule.statementKinds) : undefined,
    rule.maxAmount === null ? undefined : lte(sql`${columns.amount}`, rule.maxAmount),
    rule.minAmount === null ? undefined : gte(sql`${columns.amount}`, rule.minAmount),
  ) ?? sql`true`;

export const lineScopeCondition = (scope: LineScope, columns: RuleColumns): SQL | undefined => {
  if (scope === null) {
    return undefined;
  }
  if (scope.targets.length === 0) {
    return sql`false`;
  }
  const kind = sql`${columns.statementKind}`;
  const friendAdjustment = and(eq(kind, 'friend_transaction'), isNull(sql`${columns.accountId}`));
  const reachableBy = {
    spend: or(inArray(kind, ['expense', 'outside_transaction']), friendAdjustment),
    income: or(eq(kind, 'outside_transaction'), friendAdjustment),
  };
  return or(
    ...scope.targets.map((target) =>
      and(
        or(
          and(
            gte(columns.createdAt, target.start),
            lt(columns.createdAt, target.end),
            target.movedOut.length === 0 ? undefined : notInArray(columns.id, target.movedOut),
          ),
          target.broughtIn.length === 0 ? undefined : inArray(columns.id, target.broughtIn),
        ),
        reachableBy[target.side],
        ruleMatches(target.rule, columns),
        ...target.claimedEarlier.map((rule) => not(ruleMatches(rule, columns))),
      ),
    ),
  );
};

export const resolveLineScope = instrumentedFunction(
  'resolveLineScope',
  async (db: Database, userId: string, lineIds: string[]): Promise<LineScope> => {
    if (lineIds.length === 0) {
      return null;
    }
    const years = await db.select().from(budgetYears).where(eq(budgetYears.userId, userId));
    if (years.length === 0) {
      return { targets: [] };
    }
    const yearIds = years.map((year) => year.id);
    const [spendLines, incomeLines] = await Promise.all([
      db
        .select()
        .from(budgetLines)
        .where(inArray(budgetLines.budgetYearId, yearIds))
        .orderBy(asc(budgetLines.position)),
      db
        .select()
        .from(budgetIncomeLines)
        .where(
          and(
            inArray(budgetIncomeLines.budgetYearId, yearIds),
            eq(budgetIncomeLines.source, 'statements'),
          ),
        )
        .orderBy(asc(budgetIncomeLines.position)),
    ]);
    const timeZone = await getTimezone();
    const yearById = new Map(years.map((year) => [year.id, year]));
    const assigned = (await getBudgetStatements(db, userId, null, new Set(yearIds))).filter(
      (statement) => statement.assignedYearId !== null,
    );
    const placement = (yearId: string) => ({
      broughtIn: assigned
        .filter((statement) => statement.assignedYearId === yearId)
        .map((statement) => statement.id),
      movedOut: assigned
        .filter((statement) => statement.assignedYearId !== yearId)
        .map((statement) => statement.id),
    });
    const targets: LineTarget[] = [];
    const rulesBefore = (
      family: Array<{ budgetYearId: string; position: number; rule: unknown }>,
      line: { budgetYearId: string; position: number },
    ) =>
      family
        .filter((other) => other.budgetYearId === line.budgetYearId)
        .filter((other) => other.position < line.position)
        .map((other) => parseRule(other.rule));
    for (const line of spendLines) {
      const year = yearById.get(line.budgetYearId);
      if (!lineIds.includes(line.id) || year === undefined) {
        continue;
      }
      targets.push({
        ...budgetWindow(year, timeZone),
        ...placement(year.id),
        rule: parseRule(line.rule),
        claimedEarlier: rulesBefore(spendLines, line),
        side: 'spend',
      });
    }
    for (const line of incomeLines) {
      const year = yearById.get(line.budgetYearId);
      if (!lineIds.includes(line.id) || year === undefined) {
        continue;
      }
      targets.push({
        ...budgetWindow(year, timeZone),
        ...placement(year.id),
        rule: parseRule(line.rule),
        claimedEarlier: [
          ...spendLines
            .filter((other) => other.budgetYearId === line.budgetYearId)
            .map((other) => parseRule(other.rule)),
          ...rulesBefore(incomeLines, line),
        ],
        side: 'income',
      });
    }
    return { targets };
  },
);

export type LineOption = {
  id: string;
  name: string;
  kind: 'spend' | 'income';
  yearName: string;
};

export const getLineOptions = instrumentedFunction(
  'getLineOptions',
  async (db: Database, userId: string): Promise<LineOption[]> => {
    const [spendRows, incomeRows] = await Promise.all([
      db
        .select({ id: budgetLines.id, name: budgetLines.name, yearName: budgetYears.name })
        .from(budgetLines)
        .innerJoin(budgetYears, eq(budgetYears.id, budgetLines.budgetYearId))
        .where(eq(budgetYears.userId, userId))
        .orderBy(desc(budgetYears.startDate), asc(budgetLines.position)),
      db
        .select({
          id: budgetIncomeLines.id,
          name: budgetIncomeLines.name,
          yearName: budgetYears.name,
        })
        .from(budgetIncomeLines)
        .innerJoin(budgetYears, eq(budgetYears.id, budgetIncomeLines.budgetYearId))
        .where(and(eq(budgetYears.userId, userId), eq(budgetIncomeLines.source, 'statements')))
        .orderBy(desc(budgetYears.startDate), asc(budgetIncomeLines.position)),
    ]);
    return [
      ...spendRows.map((row) => ({ ...row, kind: 'spend' as const })),
      ...incomeRows.map((row) => ({ ...row, kind: 'income' as const })),
    ];
  },
);

export const resolveChartLineScope = instrumentedFunction(
  'resolveChartLineScope',
  async (
    db: Database,
    userId: string,
    lineId: string,
    start?: Date,
    end?: Date,
  ): Promise<LineScope> => {
    if (start === undefined || end === undefined) {
      return { targets: [] };
    }
    const latest = (await getCurrentYear(db, userId, await getTimezone())) ?? undefined;
    if (latest === undefined) {
      return { targets: [] };
    }
    const lines = await db
      .select({ id: budgetLines.id, position: budgetLines.position, rule: budgetLines.rule })
      .from(budgetLines)
      .where(eq(budgetLines.budgetYearId, latest.id))
      .orderBy(asc(budgetLines.position));
    const line = lines.find((candidate) => candidate.id === lineId);
    if (line === undefined) {
      return { targets: [] };
    }
    return {
      targets: [
        {
          start,
          end,
          broughtIn: [],
          movedOut: [],
          rule: parseRule(line.rule),
          claimedEarlier: lines
            .filter((other) => other.position < line.position)
            .map((other) => parseRule(other.rule)),
          side: 'spend',
        },
      ],
    };
  },
);
