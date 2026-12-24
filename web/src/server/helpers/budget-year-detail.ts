import { addMonths } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { eq } from 'drizzle-orm';

import { budgetYears } from '@/db/schema';
import { balanceEffect, balanceShiftAt, belongsToYear } from '@/lib/budget-assignment';
import { cycleAllowance, monthsBetween, project } from '@/lib/budget-projection';
import {
  budgetWindow,
  cycleStartDayOf,
  nextCycleStart,
  zonedCycleStart,
  zonedDaysBetween,
} from '@/lib/budget-year';
import { getTimezone } from '@/lib/date';
import { type Database } from '@/lib/db';

import {
  clampCycle,
  cycleKeyFor,
  getBudgetStatements,
  getScheduledTotals,
  getYearIncomeLines,
  getYearLines,
  spentOnDiscretionary,
  summariseByCycle,
  summariseIncome,
  summariseLines,
} from './budget';
import { getPendingIncome } from './pending-income';
import { getPendingSmsEstimate } from './sms-estimate';
import { getNetBalance } from './summary';

export const YEAR_NOT_FOUND = 'Budget year not found';

export const loadYearDetail = async (db: Database, userId: string, budgetYearId: string) => {
  const years = await db.select().from(budgetYears).where(eq(budgetYears.userId, userId));
  const year = years.find((candidate) => candidate.id === budgetYearId);
  if (year === undefined) {
    throw new Error(YEAR_NOT_FOUND);
  }
  const timeZone = await getTimezone();
  const windowById = new Map(years.map(({ id, ...span }) => [id, budgetWindow(span, timeZone)]));
  const yearIds = new Set(windowById.keys());
  const window = budgetWindow(year, timeZone);
  const zoned = (date: Date) => toZonedTime(date, timeZone);
  const [lines, incomeLines] = await Promise.all([
    getYearLines(db, year.id),
    getYearIncomeLines(db, year.id),
  ]);
  const candidates = await getBudgetStatements(db, userId, window, yearIds);
  const scoped = candidates.filter((statement) => belongsToYear(statement, year.id, window));
  const paidLater = scoped.filter((statement) => statement.createdAt >= window.end);
  const { totals, unclaimed, actualsByLine } = summariseLines(lines, scoped);
  const now = new Date();
  const started = window.start <= now;
  const from = started ? now : window.start;
  const until = window.end > from ? window.end : from;
  const ended = window.end <= now;
  const pending = ended
    ? { salary: 0, bonus: 0, payments: 0 }
    : await getPendingIncome(db, userId, from, until);
  const income = summariseIncome(
    incomeLines,
    scoped,
    new Set(unclaimed.map((statement) => statement.id)),
    pending,
  );
  const uncounted = [
    ...unclaimed.filter((statement) => statement.statementKind === 'expense'),
    ...income.unmatched,
  ];
  const totalMonths = monthsBetween(zoned(window.start), zoned(window.end));

  const [closing, opening] = await Promise.all([
    getNetBalance(db, userId, ended ? window.end : undefined),
    getNetBalance(db, userId, window.start),
  ]);
  const { inAccounts, owedToFriends } = closing;
  const balance = ended
    ? closing.net + balanceShiftAt(candidates, window.end, windowById)
    : closing.net;
  const openingBalance = opening.net + balanceShiftAt(candidates, window.start, windowById);

  const cyclesTotal = Math.round(totalMonths);
  const incomeCyclesRemaining = pending.payments;
  const cyclesElapsed = Math.max(cyclesTotal - incomeCyclesRemaining, 0);
  const monthsRemaining = Math.max(monthsBetween(zoned(from), zoned(until)), 0);

  const earmarkedIncome = new Map(income.earmarked);
  const openingLineId =
    year.openingBalanceDestination === 'line' &&
    lines.some((line) => line.id === year.openingBalanceLineId)
      ? year.openingBalanceLineId
      : null;
  if (openingLineId !== null) {
    earmarkedIncome.set(openingLineId, (earmarkedIncome.get(openingLineId) ?? 0) + openingBalance);
  }
  const openingInWaterfall =
    year.openingBalanceDestination === 'waterfall' ||
    (year.openingBalanceDestination === 'line' && openingLineId === null);
  const keptOutside =
    (year.openingBalanceDestination === 'excluded' ? openingBalance : 0) +
    incomeLines
      .filter((line) => line.destination === 'excluded' && line.source === 'statements')
      .reduce((sum, line) => sum + (income.claimedByLine.get(line.id) ?? 0), 0);

  const pendingSms =
    started && !ended ? await getPendingSmsEstimate(db, userId) : { totalSpend: 0, count: 0 };

  const scheduled = await getScheduledTotals(
    db,
    userId,
    lines,
    scoped,
    { yearId: year.id, window, now },
    yearIds,
  );

  const projection = project(
    totals.map((line) => ({
      lineId: line.lineId,
      name: line.name,
      allocationKind: line.allocationKind,
      allocationAmount: line.allocationAmount,
      discretionary: line.discretionary,
      closed: line.closed || ended,
      actual: line.actual,
      earmarkedIncome: earmarkedIncome.get(line.lineId) ?? 0,
      scheduled: scheduled.get(line.lineId) ?? { year: 0, toDate: 0, remaining: 0, overdue: 0 },
      pacePerMonth: cyclesElapsed > 0 ? line.actual / cyclesElapsed : 0,
    })),
    income.waterfall,
    cyclesElapsed,
    cyclesTotal,
    openingInWaterfall ? openingBalance : 0,
    monthsRemaining,
    pendingSms.totalSpend,
    income.pendingWaterfall,
  );
  const cycleStartDay = cycleStartDayOf(year);
  const firstCycle = cycleKeyFor(window.start, cycleStartDay, timeZone);
  const lastCycle = cycleKeyFor(
    addMonths(window.start, Math.max(cyclesTotal - 1, 0)),
    cycleStartDay,
    timeZone,
  );
  const cycles = summariseByCycle(lines, scoped, cycleStartDay, timeZone, lastCycle, firstCycle);
  const openCycle = clampCycle(cycleKeyFor(from, cycleStartDay, timeZone), lastCycle);
  const spentThisCycle = spentOnDiscretionary(
    cycles.find((row) => row.cycle === openCycle),
    lines,
  );
  const cycleStart = zonedCycleStart(openCycle, cycleStartDay, timeZone);
  const nextCycle = nextCycleStart(cycleStart, timeZone);
  const cycleEnd = openCycle !== lastCycle && nextCycle < window.end ? nextCycle : window.end;
  const daysLeft = Math.max(zonedDaysBetween(from, cycleEnd, timeZone), 0);
  const allowanceInputs = {
    spent: spentThisCycle + pendingSms.totalSpend,
    monthsFromCycleStart: monthsBetween(zoned(cycleStart), zoned(window.end)),
    cycleMonths: monthsBetween(zoned(cycleStart), zoned(cycleEnd)),
    daysLeftInCycle: daysLeft,
    daysInCycle: zonedDaysBetween(cycleStart, cycleEnd, timeZone),
  };
  const thisCycle = {
    key: openCycle,
    endsOn: cycleEnd,
    daysLeft,
    recorded: spentThisCycle,
    allowanceInputs,
    ...cycleAllowance({ affordable: projection.affordable, ...allowanceInputs }),
  };

  return {
    year,
    window,
    started,
    ended,
    daysLeftInYear: Math.max(zonedDaysBetween(from, window.end, timeZone), 0),
    lines,
    incomeLines,
    totals,
    projection,
    actualsByLine,
    commitmentsByLine: Object.fromEntries(
      [...scheduled].map(([lineId, schedule]) => [lineId, schedule.pendingPayments]),
    ),
    balance,
    balanceAtEnd: closing.net,
    paidLater: paidLater.reduce((sum, statement) => sum + balanceEffect(statement), 0),
    statementRange: {
      start: new Date(
        Math.min(window.start.getTime(), ...scoped.map(({ createdAt }) => createdAt.getTime())),
      ),
      end: new Date(
        Math.max(window.end.getTime(), ...scoped.map(({ createdAt }) => createdAt.getTime() + 1)),
      ),
    },
    balanceParts: { inAccounts, owedToFriends },
    pendingSpend: pendingSms.totalSpend,
    pendingCount: pendingSms.count,
    openingBalance,
    keptOutside,
    incomeCyclesRemaining,
    pendingIncome: pending,
    pendingCounted: income.pendingCounted,
    incomeByLine: Object.fromEntries(
      incomeLines.map((line) => [
        line.id,
        income.pendingByLine.get(line.id) ?? income.claimedByLine.get(line.id) ?? 0,
      ]),
    ),
    cycles,
    thisCycle,
    uncounted: uncounted
      .toSorted((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .map((statement) => ({
        id: statement.id,
        createdAt: statement.createdAt,
        category: statement.category,
        tags: statement.tags,
        statementKind: statement.statementKind,
        balanceEffect: -statement.costAmount,
      })),
  };
};
