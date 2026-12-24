import { randomUUID } from 'node:crypto';

import { and, asc, eq, max } from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { runTogether } from '@/db/dialect';
import { budgetIncomeLines, budgetLines, budgetYears, emis, statements } from '@/db/schema';
import { spansOverlap, toCalendarDate } from '@/lib/budget-year';
import { getTimezone } from '@/lib/date';
import { type Database } from '@/lib/db';
import {
  expenseLineOptions,
  getCurrentYear,
  getYearIncomeLines,
  getYearLines,
} from '@/server/helpers/budget';
import { getLineOptions } from '@/server/helpers/budget-line-filter';
import { loadYearDetail, YEAR_NOT_FOUND } from '@/server/helpers/budget-year-detail';
import { getEmiData, getStatementAttributes } from '@/server/helpers/emi';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import {
  budgetIncomeLineSchema,
  budgetLineEditSchema,
  budgetLineFormSchema,
  budgetYearSchema,
} from '@/types/budget';

const assertOwnedYear = async (db: Database, userId: string, budgetYearId: string) => {
  const years = await db
    .select()
    .from(budgetYears)
    .where(and(eq(budgetYears.id, budgetYearId), eq(budgetYears.userId, userId)));
  if (years.length === 0) {
    throw new Error(YEAR_NOT_FOUND);
  }
  return years[0];
};

type YearLineTable = typeof budgetLines | typeof budgetIncomeLines;

const nextLinePosition = async (db: Database, table: YearLineTable, budgetYearId: string) => {
  const [{ last }] = await db
    .select({ last: max(table.position) })
    .from(table)
    .where(eq(table.budgetYearId, budgetYearId));
  return (last ?? -1) + 1;
};

const reorderYearLines = (
  db: Database,
  table: YearLineTable,
  budgetYearId: string,
  orderedIds: string[],
) =>
  runTogether(
    db,
    orderedIds.map((id, position) =>
      db
        .update(table)
        .set({ position })
        .where(and(eq(table.id, id), eq(table.budgetYearId, budgetYearId))),
    ),
  );

const deleteYearLine = (db: Database, table: YearLineTable, budgetYearId: string, id: string) =>
  db.delete(table).where(and(eq(table.id, id), eq(table.budgetYearId, budgetYearId)));

const calendarSpan = async (input: { startDate: Date; endDate: Date }) => {
  const timeZone = await getTimezone();
  const span = {
    startDate: toCalendarDate(input.startDate, timeZone),
    endDate: toCalendarDate(input.endDate, timeZone),
  };
  if (span.endDate < span.startDate) {
    throw new Error('The last day must be on or after the first day');
  }
  return span;
};

const assertNoOverlap = async (
  db: Database,
  userId: string,
  span: { startDate: Date; endDate: Date },
  exceptId?: string,
) => {
  const years = await db.select().from(budgetYears).where(eq(budgetYears.userId, userId));
  const clash = years.find((year) => year.id !== exceptId && spansOverlap(year, span));
  if (clash !== undefined) {
    throw new Error(`These dates overlap the budget year "${clash.name}"`);
  }
};

export const budgetRouter = createTRPCRouter({
  getExpenseLines: protectedProcedure.query(async ({ ctx }) => {
    const year = await getCurrentYear(ctx.db, ctx.user.id, await getTimezone());
    if (year === null) {
      return [];
    }
    return expenseLineOptions(await getYearLines(ctx.db, year.id));
  }),

  getLineOptions: protectedProcedure.query(({ ctx }) => getLineOptions(ctx.db, ctx.user.id)),

  getYears: protectedProcedure.query(async ({ ctx }) =>
    ctx.db
      .select()
      .from(budgetYears)
      .where(eq(budgetYears.userId, ctx.user.id))
      .orderBy(asc(budgetYears.startDate)),
  ),

  getCurrentYearId: protectedProcedure.query(
    async ({ ctx }) => (await getCurrentYear(ctx.db, ctx.user.id, await getTimezone()))?.id ?? null,
  ),

  createYear: protectedProcedure.input(budgetYearSchema).mutation(async ({ ctx, input }) => {
    const span = await calendarSpan(input);
    await assertNoOverlap(ctx.db, ctx.user.id, span);
    const [created] = await ctx.db
      .insert(budgetYears)
      .values({ ...input, ...span, userId: ctx.user.id })
      .returning();
    return created;
  }),

  updateYear: protectedProcedure
    .input(budgetYearSchema.extend({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.id);
      const { id, ...rest } = input;
      const span = await calendarSpan(rest);
      await assertNoOverlap(ctx.db, ctx.user.id, span, id);
      await ctx.db
        .update(budgetYears)
        .set({ ...rest, ...span })
        .where(eq(budgetYears.id, id));
    }),

  getYearDetail: protectedProcedure
    .input(z.object({ budgetYearId: z.string() }))
    .query(({ ctx, input }) => loadYearDetail(ctx.db, ctx.user.id, input.budgetYearId)),

  assignYear: protectedProcedure
    .input(
      z.object({
        kind: z.enum(['statement', 'emi']),
        id: z.uuid(),
        budgetYearId: z.uuid().nullable(),
      }),
    )
    .mutation(({ ctx, input }) =>
      atomic(ctx.db, ctx.user.id, async (queue) => {
        if (input.budgetYearId !== null) {
          await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
        }
        const budgetYearId = input.budgetYearId ?? undefined;
        if (input.kind === 'emi') {
          const { additionalAttributes } = await getEmiData(ctx.db, ctx.user.id, input.id);
          queue(
            ctx.db
              .update(emis)
              .set({ additionalAttributes: { ...additionalAttributes, budgetYearId } })
              .where(and(eq(emis.id, input.id), eq(emis.userId, ctx.user.id))),
          );
        } else {
          const { attributes } = await getStatementAttributes(ctx.db, ctx.user.id, input.id);
          queue(
            ctx.db
              .update(statements)
              .set({ additionalAttributes: { ...attributes, budgetYearId } })
              .where(and(eq(statements.id, input.id), eq(statements.userId, ctx.user.id))),
          );
        }
        return () => ({ success: true });
      }),
    ),

  setGoal: protectedProcedure
    .input(z.object({ budgetYearId: z.string(), amount: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      const updated = await ctx.db
        .update(budgetLines)
        .set({ allocationAmount: String(input.amount) })
        .where(
          and(
            eq(budgetLines.budgetYearId, input.budgetYearId),
            eq(budgetLines.allocationKind, 'residual'),
          ),
        )
        .returning({ id: budgetLines.id });
      if (updated.length === 0) {
        throw new Error('This year has no investment line to set a goal on');
      }
    }),

  copyLinesFromYear: protectedProcedure
    .input(z.object({ budgetYearId: z.string(), sourceYearId: z.string() }))
    .mutation(({ ctx, input }) =>
      atomic(ctx.db, ctx.user.id, async (queue) => {
        if (input.budgetYearId === input.sourceYearId) {
          throw new Error('Pick a different year to copy from');
        }
        await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
        await assertOwnedYear(ctx.db, ctx.user.id, input.sourceYearId);
        const [sourceLines, sourceIncome, targetLines, targetIncome] = await Promise.all([
          getYearLines(ctx.db, input.sourceYearId),
          getYearIncomeLines(ctx.db, input.sourceYearId),
          getYearLines(ctx.db, input.budgetYearId),
          getYearIncomeLines(ctx.db, input.budgetYearId),
        ]);
        const lineIdBySource = new Map<string, string>();
        const targetLineByName = new Map(targetLines.map((line) => [line.name, line.id]));
        let linePosition = await nextLinePosition(ctx.db, budgetLines, input.budgetYearId);
        let addedLines = 0;
        for (const line of sourceLines) {
          const existing = targetLineByName.get(line.name);
          if (existing !== undefined) {
            lineIdBySource.set(line.id, existing);
            continue;
          }
          const id = randomUUID();
          queue(
            ctx.db.insert(budgetLines).values({
              id,
              budgetYearId: input.budgetYearId,
              name: line.name,
              position: linePosition,
              rule: line.rule,
              allocationKind: line.allocationKind,
              allocationAmount: line.allocationAmount,
              discretionary: line.discretionary,
              closed: false,
            }),
          );
          lineIdBySource.set(line.id, id);
          linePosition += 1;
          addedLines += 1;
        }
        const targetIncomeNames = new Set(targetIncome.map((line) => line.name));
        let incomePosition = await nextLinePosition(ctx.db, budgetIncomeLines, input.budgetYearId);
        let addedIncome = 0;
        for (const line of sourceIncome) {
          if (targetIncomeNames.has(line.name)) {
            continue;
          }
          queue(
            ctx.db.insert(budgetIncomeLines).values({
              budgetYearId: input.budgetYearId,
              name: line.name,
              position: incomePosition,
              rule: line.rule,
              source: line.source,
              destination: line.destination,
              destinationLineId:
                line.destinationLineId === null
                  ? null
                  : (lineIdBySource.get(line.destinationLineId) ?? null),
            }),
          );
          incomePosition += 1;
          addedIncome += 1;
        }
        return () => ({ addedLines, addedIncome });
      }),
    ),

  createLine: protectedProcedure.input(budgetLineFormSchema).mutation(({ ctx, input }) =>
    atomic(ctx.db, ctx.user.id, async (queue) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      const created = queue(
        ctx.db
          .insert(budgetLines)
          .values({
            ...input,
            position: await nextLinePosition(ctx.db, budgetLines, input.budgetYearId),
          })
          .returning(),
      );
      return () => created.rows()[0];
    }),
  ),

  updateLine: protectedProcedure.input(budgetLineEditSchema).mutation(async ({ ctx, input }) => {
    await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
    const { id, budgetYearId, ...rest } = input;
    await ctx.db
      .update(budgetLines)
      .set(rest)
      .where(and(eq(budgetLines.id, id), eq(budgetLines.budgetYearId, budgetYearId)));
  }),

  deleteLine: protectedProcedure
    .input(z.object({ id: z.string(), budgetYearId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      await deleteYearLine(ctx.db, budgetLines, input.budgetYearId, input.id);
    }),

  reorderLines: protectedProcedure
    .input(z.object({ budgetYearId: z.string(), orderedIds: z.array(z.string()) }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      await reorderYearLines(ctx.db, budgetLines, input.budgetYearId, input.orderedIds);
    }),

  createIncomeLine: protectedProcedure
    .input(budgetIncomeLineSchema.extend({ budgetYearId: z.string() }))
    .mutation(({ ctx, input }) =>
      atomic(ctx.db, ctx.user.id, async (queue) => {
        await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
        const created = queue(
          ctx.db
            .insert(budgetIncomeLines)
            .values({
              ...input,
              position: await nextLinePosition(ctx.db, budgetIncomeLines, input.budgetYearId),
            })
            .returning(),
        );
        return () => created.rows()[0];
      }),
    ),

  updateIncomeLine: protectedProcedure
    .input(budgetIncomeLineSchema.extend({ id: z.string(), budgetYearId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      const { id, budgetYearId, ...rest } = input;
      await ctx.db
        .update(budgetIncomeLines)
        .set(rest)
        .where(and(eq(budgetIncomeLines.id, id), eq(budgetIncomeLines.budgetYearId, budgetYearId)));
    }),

  reorderIncomeLines: protectedProcedure
    .input(z.object({ budgetYearId: z.string(), orderedIds: z.array(z.string()) }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      await reorderYearLines(ctx.db, budgetIncomeLines, input.budgetYearId, input.orderedIds);
    }),

  deleteIncomeLine: protectedProcedure
    .input(z.object({ id: z.string(), budgetYearId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await assertOwnedYear(ctx.db, ctx.user.id, input.budgetYearId);
      await deleteYearLine(ctx.db, budgetIncomeLines, input.budgetYearId, input.id);
    }),
});
