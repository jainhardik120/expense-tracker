import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  lte,
  sql,
  count as countRows,
} from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { statementAttribute } from '@/db/attribute-sql';
import type { StatementAttributes } from '@/db/attributes';
import { accountMovement, asText, nameOrder, totalOf } from '@/db/expressions';
import { recurringPayments, statements } from '@/db/schema';
import { getDefaultDateRange, getTimezone, startOfDayLocal } from '@/lib/date';
import { type Database } from '@/lib/db';
import {
  isRecurringPaymentActive,
  getPeriodInDays,
  generatePaymentSchedule,
  findScheduledOccurrence,
  isOccurrenceSettled,
  assertLinkableDate,
} from '@/server/helpers/recurring-calculations';
import { prepareLinkedStatement } from '@/server/helpers/statement';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import {
  createRecurringPaymentSchema,
  createStatementSchema,
  recurringPaymentParserSchema,
} from '@/types';

import {
  getLinkedStatementsRecurringPayment,
  getRecurringLinkedStatements,
  getRecurringPayment,
  getStatementAttributes,
} from '../helpers/emi';

const RECURRING_PAYMENT_NOT_FOUND = 'Recurring payment not found';

const isEnded = () =>
  and(isNotNull(recurringPayments.endDate), lte(recurringPayments.endDate, new Date()));

const linkedToPayment = and(
  eq(statements.userId, recurringPayments.userId),
  eq(statementAttribute('recurringPaymentId'), asText(recurringPayments.id)),
);

const paymentDates = async (input: { startDate: Date; endDate: Date | null }) => {
  const timezone = await getTimezone();
  const startDate = startOfDayLocal(input.startDate, timezone);
  const endDate = input.endDate === null ? null : startOfDayLocal(input.endDate, timezone);
  if (endDate !== null && endDate < startDate) {
    throw new Error('The end date must be on or after the start date');
  }
  return { startDate, endDate };
};

const setStatementAttributes = (
  db: Database,
  userId: string,
  statementId: string,
  changes: StatementAttributes,
) =>
  atomic(db, userId, async (queue) => {
    const { attributes } = await getStatementAttributes(db, userId, statementId);
    queue(
      db
        .update(statements)
        .set({ additionalAttributes: { ...attributes, ...changes } })
        .where(eq(statements.id, statementId)),
    );
    return () => ({ success: true });
  });

export const recurringPaymentsRouter = createTRPCRouter({
  getRecurringPayments: protectedProcedure
    .input(recurringPaymentParserSchema)
    .query(async ({ ctx, input }) => {
      const conditions = [eq(recurringPayments.userId, ctx.user.id)];

      if (input.category.length > 0) {
        conditions.push(inArray(recurringPayments.category, input.category));
      }

      if (input.frequency.length > 0) {
        conditions.push(inArray(recurringPayments.frequency, input.frequency));
      }

      const [{ count }] = await ctx.db
        .select({ count: countRows() })
        .from(recurringPayments)
        .where(and(...conditions));

      const offset = (input.page - 1) * input.perPage;
      const totalPaid = ctx.db
        .select({ value: totalOf(sql`-(${accountMovement})`) })
        .from(statements)
        .where(linkedToPayment);
      const transactionCount = ctx.db
        .select({ value: countRows() })
        .from(statements)
        .where(linkedToPayment);
      const payments = await ctx.db
        .select({
          ...getTableColumns(recurringPayments),
          totalPaid: sql<string>`(${totalPaid})`.mapWith(String),
          transactionCount: sql<number>`(${transactionCount})`.mapWith(Number),
        })
        .from(recurringPayments)
        .where(and(...conditions))
        .orderBy(asc(sql`${isEnded()}`), nameOrder(recurringPayments.name))
        .limit(input.perPage)
        .offset(offset);

      const pageCount = Math.ceil(count / input.perPage);

      const timezone = await getTimezone();
      const linked = await getRecurringLinkedStatements(ctx.db, ctx.user.id);
      const now = new Date();
      const withSchedule = payments.map((payment) => {
        const { schedule, nextPaymentDate } = generatePaymentSchedule(
          payment,
          linked.filter((statement) => statement.recurringPaymentId === payment.id),
          timezone,
          now,
        );
        return {
          ...payment,
          nextPaymentDate,
          missedDates: schedule
            .filter((entry) => entry.status === 'missed')
            .map((entry) => entry.scheduledDate),
        };
      });

      return {
        recurringPayments: withSchedule,
        pageCount,
        rowsCount: count,
      };
    }),

  createRecurringPayment: protectedProcedure
    .input(createRecurringPaymentSchema)
    .mutation(async ({ ctx, input }) => {
      const { startDate, endDate } = await paymentDates(input);
      return ctx.db
        .insert(recurringPayments)
        .values({
          userId: ctx.user.id,
          ...input,
          startDate,
          endDate,
        })
        .returning({ id: recurringPayments.id });
    }),

  updateRecurringPayment: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        ...createRecurringPaymentSchema.shape,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...updateData } = input;
      const { startDate, endDate } = await paymentDates(updateData);
      const result = await ctx.db
        .update(recurringPayments)
        .set({ ...updateData, startDate, endDate })
        .where(and(eq(recurringPayments.id, id), eq(recurringPayments.userId, ctx.user.id)))
        .returning({ id: recurringPayments.id });

      if (result.length === 0) {
        throw new Error('Recurring payment not found or access denied');
      }

      return result;
    }),

  deleteRecurringPayment: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const result = await ctx.db
        .delete(recurringPayments)
        .where(and(eq(recurringPayments.id, input.id), eq(recurringPayments.userId, ctx.user.id)))
        .returning({ id: recurringPayments.id });

      if (result.length === 0) {
        throw new Error(RECURRING_PAYMENT_NOT_FOUND);
      }

      return result;
    }),

  getLinkCandidates: protectedProcedure
    .input(z.object({ statementDate: z.date() }))
    .query(async ({ ctx, input }) => {
      const timezone = await getTimezone();
      const allRecurringPayments = await ctx.db
        .select()
        .from(recurringPayments)
        .where(eq(recurringPayments.userId, ctx.user.id));
      const linkedStatements = await getRecurringLinkedStatements(ctx.db, ctx.user.id);
      const linkedByPayment = new Map<string, typeof linkedStatements>();
      for (const statement of linkedStatements) {
        const existing = linkedByPayment.get(statement.recurringPaymentId) ?? [];
        existing.push(statement);
        linkedByPayment.set(statement.recurringPaymentId, existing);
      }
      return allRecurringPayments
        .map((recurringPayment) => {
          const occurrence = findScheduledOccurrence(
            recurringPayment,
            input.statementDate,
            timezone,
          );
          if (occurrence === null) {
            return null;
          }
          const settled = isOccurrenceSettled(
            recurringPayment,
            occurrence,
            linkedByPayment.get(recurringPayment.id) ?? [],
            timezone,
          );
          if (settled) {
            return null;
          }
          return {
            id: recurringPayment.id,
            name: recurringPayment.name,
            category: recurringPayment.category,
            amount: recurringPayment.amount,
            scheduledDate: occurrence,
          };
        })
        .filter((candidate) => candidate !== null)
        .sort(
          (left, right) =>
            Math.abs(left.scheduledDate.getTime() - input.statementDate.getTime()) -
            Math.abs(right.scheduledDate.getTime() - input.statementDate.getTime()),
        );
    }),

  linkStatement: protectedProcedure
    .input(
      z.object({
        recurringPaymentId: z.string(),
        statementId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [recurringPayment, timezone] = await Promise.all([
        getRecurringPayment(ctx.db, ctx.user.id, input.recurringPaymentId),
        getTimezone(),
      ]);
      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const { attributes, createdAt } = await getStatementAttributes(
          ctx.db,
          ctx.user.id,
          input.statementId,
        );
        assertLinkableDate(
          recurringPayment,
          createdAt,
          await getLinkedStatementsRecurringPayment(ctx.db, ctx.user.id, recurringPayment.id),
          timezone,
        );
        queue(
          ctx.db
            .update(statements)
            .set({
              additionalAttributes: { ...attributes, recurringPaymentId: input.recurringPaymentId },
            })
            .where(eq(statements.id, input.statementId)),
        );
        return () => ({ success: true });
      });
    }),

  recordPayment: protectedProcedure
    .input(createStatementSchema.extend({ recurringPaymentId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { recurringPaymentId, ...statement } = input;
      const [recurringPayment, timezone] = await Promise.all([
        getRecurringPayment(ctx.db, ctx.user.id, recurringPaymentId),
        getTimezone(),
      ]);
      assertLinkableDate(
        recurringPayment,
        statement.createdAt,
        await getLinkedStatementsRecurringPayment(ctx.db, ctx.user.id, recurringPaymentId),
        timezone,
      );
      const values = await prepareLinkedStatement(ctx.db, ctx.user.id, statement, {
        recurringPaymentId,
      });
      return ctx.db.insert(statements).values(values).returning({ id: statements.id });
    }),

  unlinkStatement: protectedProcedure
    .input(
      z.object({
        statementId: z.string(),
      }),
    )
    .mutation(({ ctx, input }) =>
      setStatementAttributes(ctx.db, ctx.user.id, input.statementId, {
        recurringPaymentId: undefined,
      }),
    ),

  getRecurringPaymentDetails: protectedProcedure
    .input(
      z.object({
        recurringPaymentId: z.string(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const timezone = await getTimezone();
      const { endOfYear } = getDefaultDateRange(timezone);

      const recurringPayment = await getRecurringPayment(
        ctx.db,
        ctx.user.id,
        input.recurringPaymentId,
      );

      const linkedStatements = await getLinkedStatementsRecurringPayment(
        ctx.db,
        ctx.user.id,
        input.recurringPaymentId,
      );

      const { schedule, nextPaymentDate } = generatePaymentSchedule(
        recurringPayment,
        linkedStatements,
        timezone,
        endOfYear,
      );

      const multiplier = parseFloat(recurringPayment.frequencyMultiplier);
      const periodDays = getPeriodInDays(recurringPayment.frequency, multiplier);

      return {
        recurringPayment,
        linkedStatements,
        schedule,
        nextPaymentDate,
        isActive: isRecurringPaymentActive(recurringPayment),
        periodDays,
      };
    }),
});
