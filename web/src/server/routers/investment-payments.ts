import { TRPCError } from '@trpc/server';
import { addDays, differenceInCalendarDays, subDays } from 'date-fns';
import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql, count } from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { totalOf } from '@/db/expressions';
import {
  bankAccount,
  investmentPayments,
  investments,
  marketInstruments,
  mutualFundSchemes,
  selfTransferStatements,
  statements,
} from '@/db/schema';
import type { Database } from '@/lib/db';
import { tradeResult } from '@/lib/investment-lots';
import { withInvestedInr } from '@/server/helpers/investment/invested-inr';
import { roundCurrency } from '@/server/helpers/investment/payments';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import { amount } from '@/types';

const PAYMENT_LOOKBACK_DAYS = 180;
const PAYMENT_LOOKAHEAD_DAYS = 10;
const INVESTMENT_LOOKBACK_DAYS = 10;
const INVESTMENT_LOOKAHEAD_DAYS = 180;
const PROCEEDS_LOOKBACK_DAYS = 10;
const PROCEEDS_LOOKAHEAD_DAYS = 30;
const PAISA = 0.005;
const INVESTMENT_CATEGORY = 'Investment';

const instrumentName = sql<
  string | null
>`coalesce(${mutualFundSchemes.schemeName}, ${marketInstruments.name})`;

const allocatedByStatement = async (db: Database, statementIds: string[]) => {
  if (statementIds.length === 0) {
    return new Map<string, number>();
  }
  const rows = await db
    .select({
      statementId: investmentPayments.statementId,
      total: totalOf(investmentPayments.amount),
    })
    .from(investmentPayments)
    .where(inArray(investmentPayments.statementId, statementIds))
    .groupBy(investmentPayments.statementId);
  return new Map(rows.map((row) => [row.statementId, Number(row.total)]));
};

const allocatedByInvestment = async (
  db: Database,
  investmentIds: string[],
  direction: 'out' | 'in',
) => {
  if (investmentIds.length === 0) {
    return new Map<string, number>();
  }
  const rows = await db
    .select({
      investmentId: investmentPayments.investmentId,
      total: totalOf(investmentPayments.amount),
    })
    .from(investmentPayments)
    .innerJoin(statements, eq(statements.id, investmentPayments.statementId))
    .where(
      and(
        inArray(investmentPayments.investmentId, investmentIds),
        direction === 'out' ? lt(statements.amount, '0') : gt(statements.amount, '0'),
      ),
    )
    .groupBy(investmentPayments.investmentId);
  return new Map(rows.map((row) => [row.investmentId, Number(row.total)]));
};

const investmentWithName = (db: Database) =>
  db
    .select({
      id: investments.id,
      kind: investments.investmentKind,
      code: investments.instrumentCode,
      stockMarket: investments.stockMarket,
      investmentDate: investments.investmentDate,
      investmentAmount: investments.investmentAmount,
      units: investments.units,
      purchaseFxRate: investments.purchaseFxRate,
      isClosed: investments.isClosed,
      closedAt: investments.closedAt,
      closedAmount: investments.amount,
      name: instrumentName,
    })
    .from(investments)
    .leftJoin(
      mutualFundSchemes,
      and(
        eq(investments.investmentKind, 'mutual_funds'),
        eq(mutualFundSchemes.schemeCode, investments.instrumentCode),
      ),
    )
    .leftJoin(
      marketInstruments,
      eq(
        marketInstruments.instrumentKey,
        sql`${investments.investmentKind} || ':' || coalesce(${investments.stockMarket}, 'IN') || ':' || ${investments.instrumentCode}`,
      ),
    );

const getOwnedInvestment = async (db: Database, userId: string, investmentId: string) => {
  const rows = await investmentWithName(db).where(
    and(eq(investments.id, investmentId), eq(investments.userId, userId)),
  );
  if (rows.length === 0) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' });
  }
  const [investment] = await withInvestedInr(rows);
  return investment;
};

const getOwnedStatement = async (db: Database, userId: string, statementId: string) => {
  const rows = await db
    .select({
      id: statements.id,
      amount: statements.amount,
      createdAt: statements.createdAt,
      category: statements.category,
      tags: statements.tags,
      accountName: bankAccount.accountName,
    })
    .from(statements)
    .leftJoin(bankAccount, eq(bankAccount.id, statements.accountId))
    .where(and(eq(statements.id, statementId), eq(statements.userId, userId)));
  if (rows.length === 0) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Statement not found' });
  }
  return rows[0];
};

type FundingSource = { at: Date; amount: number };

const traceTransferFunding = async (
  db: Database,
  userId: string,
  accountId: string,
  statementId: string,
): Promise<FundingSource[] | null> => {
  const [ownIncome] = await db
    .select({ count: count() })
    .from(statements)
    .where(
      and(
        eq(statements.userId, userId),
        eq(statements.accountId, accountId),
        gt(statements.amount, '0'),
      ),
    );
  if (ownIncome.count > 0) {
    return null;
  }
  const outflows = await db
    .select({ id: statements.id, at: statements.createdAt, amount: statements.amount })
    .from(statements)
    .where(and(eq(statements.userId, userId), eq(statements.accountId, accountId)));
  const transfers = await db
    .select({
      at: selfTransferStatements.createdAt,
      amount: selfTransferStatements.amount,
      toId: selfTransferStatements.toAccountId,
    })
    .from(selfTransferStatements)
    .where(
      and(
        eq(selfTransferStatements.userId, userId),
        or(
          eq(selfTransferStatements.toAccountId, accountId),
          eq(selfTransferStatements.fromAccountId, accountId),
        ),
      ),
    );
  const events = [
    ...transfers.map((row) =>
      row.toId === accountId
        ? { kind: 'in' as const, at: row.at, amount: Number(row.amount), id: null }
        : { kind: 'out' as const, at: row.at, amount: Number(row.amount), id: null },
    ),
    ...outflows.map((row) => ({
      kind: 'out' as const,
      at: row.at,
      amount: Math.abs(Number(row.amount)),
      id: row.id,
    })),
  ].sort((a, b) => {
    const byTime = a.at.getTime() - b.at.getTime();
    if (byTime !== 0) {
      return byTime;
    }
    return a.kind === 'in' ? -1 : 1;
  });
  const queue: FundingSource[] = [];
  for (const event of events) {
    if (event.kind === 'in') {
      queue.push({ at: event.at, amount: event.amount });
      continue;
    }
    let need = event.amount;
    const used: FundingSource[] = [];
    while (need > PAISA && queue.length > 0) {
      const head = queue[0];
      const take = Math.min(head.amount, need);
      used.push({ ...head, amount: roundCurrency(take) });
      head.amount -= take;
      need -= take;
      if (head.amount <= PAISA) {
        queue.shift();
      }
    }
    if (event.id === statementId) {
      return used;
    }
  }
  return [];
};

const summarise = (
  invested: number,
  payments: { amount: number; paidAt: Date }[],
  investedAt: Date,
) => {
  const paid = roundCurrency(payments.reduce((sum, payment) => sum + payment.amount, 0));
  const firstPaidAt = payments.reduce<Date | null>(
    (earliest, payment) =>
      earliest === null || payment.paidAt < earliest ? payment.paidAt : earliest,
    null,
  );
  return {
    paid,
    invested,
    firstPaidAt,
    daysToInvest: firstPaidAt === null ? null : differenceInCalendarDays(investedAt, firstPaidAt),
  };
};

export const investmentPaymentsRouter = createTRPCRouter({
  getForInvestment: protectedProcedure
    .input(z.object({ investmentId: z.string() }))
    .query(async ({ ctx, input }) => {
      const investment = await getOwnedInvestment(ctx.db, ctx.user.id, input.investmentId);
      const rows = await ctx.db
        .select({
          id: investmentPayments.id,
          amount: investmentPayments.amount,
          statementId: statements.id,
          statementAmount: statements.amount,
          paidAt: statements.createdAt,
          category: statements.category,
          accountId: statements.accountId,
          accountName: bankAccount.accountName,
        })
        .from(investmentPayments)
        .innerJoin(statements, eq(statements.id, investmentPayments.statementId))
        .leftJoin(bankAccount, eq(bankAccount.id, statements.accountId))
        .where(
          and(
            eq(investmentPayments.investmentId, investment.id),
            eq(investmentPayments.userId, ctx.user.id),
          ),
        )
        .orderBy(asc(statements.createdAt));
      const allocated = await allocatedByStatement(
        ctx.db,
        rows.map((row) => row.statementId),
      );
      const outgoing = rows.filter((row) => Number(row.statementAmount) < 0);
      const incoming = rows.filter((row) => Number(row.statementAmount) > 0);
      const payments = await Promise.all(
        outgoing.map(async (row) => {
          const fundedBy =
            row.accountId === null
              ? null
              : await traceTransferFunding(ctx.db, ctx.user.id, row.accountId, row.statementId);
          const mainFunding = fundedBy?.reduce<FundingSource | null>(
            (largest, source) =>
              largest === null || source.amount > largest.amount ? source : largest,
            null,
          );
          return {
            id: row.id,
            statementId: row.statementId,
            amount: Number(row.amount),
            statementAmount: Math.abs(Number(row.statementAmount)),
            sharedWith: roundCurrency((allocated.get(row.statementId) ?? 0) - Number(row.amount)),
            spentAt: row.paidAt,
            paidAt: mainFunding?.at ?? row.paidAt,
            accountName: row.accountName,
            category: row.category,
          };
        }),
      );
      const proceeds = incoming.map((row) => ({
        id: row.id,
        statementId: row.statementId,
        amount: Number(row.amount),
        statementAmount: Number(row.statementAmount),
        receivedAt: row.paidAt,
        accountName: row.accountName,
        category: row.category,
      }));
      const summary = summarise(investment.investedInr, payments, investment.investmentDate);
      const received = roundCurrency(proceeds.reduce((sum, row) => sum + row.amount, 0));
      return {
        investment: {
          ...investment,
          investmentAmount: investment.investedInr,
          closedAmount: investment.closedAmount === null ? null : Number(investment.closedAmount),
        },
        payments,
        proceeds,
        summary: {
          ...summary,
          received: proceeds.length === 0 ? null : received,
          ...tradeResult({
            invested: summary.invested,
            paid: payments.length === 0 ? null : summary.paid,
            closedFor: investment.closedAmount === null ? null : Number(investment.closedAmount),
            received: proceeds.length === 0 ? null : received,
          }),
        },
      };
    }),

  getPaymentCandidates: protectedProcedure
    .input(z.object({ investmentId: z.string() }))
    .query(async ({ ctx, input }) => {
      const investment = await getOwnedInvestment(ctx.db, ctx.user.id, input.investmentId);
      const linked = await ctx.db
        .select({ statementId: investmentPayments.statementId })
        .from(investmentPayments)
        .where(eq(investmentPayments.investmentId, investment.id));
      const linkedIds = new Set(linked.map((row) => row.statementId));
      const findCandidates = async (
        direction: 'out' | 'in',
        anchor: Date,
        from: Date,
        to: Date,
      ) => {
        const rows = await ctx.db
          .select({
            id: statements.id,
            amount: statements.amount,
            createdAt: statements.createdAt,
            category: statements.category,
            tags: statements.tags,
            accountName: bankAccount.accountName,
          })
          .from(statements)
          .leftJoin(bankAccount, eq(bankAccount.id, statements.accountId))
          .where(
            and(
              eq(statements.userId, ctx.user.id),
              eq(statements.category, INVESTMENT_CATEGORY),
              direction === 'out' ? lt(statements.amount, '0') : gt(statements.amount, '0'),
              gte(statements.createdAt, from),
              lte(statements.createdAt, to),
            ),
          );
        const allocated = await allocatedByStatement(
          ctx.db,
          rows.map((row) => row.id),
        );
        return rows
          .map((row) => {
            const total = Math.abs(Number(row.amount));
            return {
              ...row,
              amount: total,
              remaining: roundCurrency(total - (allocated.get(row.id) ?? 0)),
              distanceDays: Math.abs(differenceInCalendarDays(anchor, row.createdAt)),
            };
          })
          .filter((row) => row.remaining > PAISA && !linkedIds.has(row.id))
          .sort((a, b) => a.distanceDays - b.distanceDays);
      };
      const { closedAt } = investment;
      return {
        payments: await findCandidates(
          'out',
          investment.investmentDate,
          subDays(investment.investmentDate, PAYMENT_LOOKBACK_DAYS),
          addDays(investment.investmentDate, PAYMENT_LOOKAHEAD_DAYS),
        ),
        proceeds:
          closedAt === null
            ? []
            : await findCandidates(
                'in',
                closedAt,
                subDays(closedAt, PROCEEDS_LOOKBACK_DAYS),
                addDays(closedAt, PROCEEDS_LOOKAHEAD_DAYS),
              ),
      };
    }),

  getForStatement: protectedProcedure
    .input(z.object({ statementId: z.string() }))
    .query(async ({ ctx, input }) => {
      const statement = await getOwnedStatement(ctx.db, ctx.user.id, input.statementId);
      const links = await ctx.db
        .select({
          id: investmentPayments.id,
          investmentId: investmentPayments.investmentId,
          amount: investmentPayments.amount,
        })
        .from(investmentPayments)
        .where(
          and(
            eq(investmentPayments.statementId, statement.id),
            eq(investmentPayments.userId, ctx.user.id),
          ),
        );
      const linkedInvestments =
        links.length === 0
          ? []
          : await withInvestedInr(
              await investmentWithName(ctx.db).where(
                inArray(
                  investments.id,
                  links.map((link) => link.investmentId),
                ),
              ),
            );
      const byId = new Map(linkedInvestments.map((row) => [row.id, row]));
      const total = Math.abs(Number(statement.amount));
      const direction = Number(statement.amount) < 0 ? 'out' : 'in';
      const allocated = roundCurrency(links.reduce((sum, link) => sum + Number(link.amount), 0));
      const candidates = await withInvestedInr(
        await investmentWithName(ctx.db).where(
          direction === 'out'
            ? and(
                eq(investments.userId, ctx.user.id),
                gte(
                  investments.investmentDate,
                  subDays(statement.createdAt, INVESTMENT_LOOKBACK_DAYS),
                ),
                lte(
                  investments.investmentDate,
                  addDays(statement.createdAt, INVESTMENT_LOOKAHEAD_DAYS),
                ),
              )
            : and(
                eq(investments.userId, ctx.user.id),
                eq(investments.isClosed, true),
                gte(investments.closedAt, subDays(statement.createdAt, PROCEEDS_LOOKAHEAD_DAYS)),
                lte(investments.closedAt, addDays(statement.createdAt, PROCEEDS_LOOKBACK_DAYS)),
              ),
        ),
      );
      const paidByInvestment = await allocatedByInvestment(
        ctx.db,
        candidates.map((row) => row.id),
        direction,
      );
      const linkedIds = new Set(links.map((link) => link.investmentId));
      return {
        statement: { ...statement, amount: total },
        direction,
        allocated,
        remaining: roundCurrency(total - allocated),
        links: links.flatMap((link) => {
          const investment = byId.get(link.investmentId);
          return investment === undefined
            ? []
            : [
                {
                  id: link.id,
                  amount: Number(link.amount),
                  investment: {
                    ...investment,
                    investmentAmount: investment.investedInr,
                    closedAmount:
                      investment.closedAmount === null ? null : Number(investment.closedAmount),
                  },
                },
              ];
        }),
        candidates: candidates
          .filter((row) => !linkedIds.has(row.id))
          .map((row) => ({
            ...row,
            investmentAmount: row.investedInr,
            closedAmount: row.closedAmount === null ? null : Number(row.closedAmount),
            alreadyPaid: paidByInvestment.get(row.id) ?? 0,
            distanceDays: Math.abs(
              differenceInCalendarDays(
                direction === 'out' ? row.investmentDate : (row.closedAt ?? row.investmentDate),
                statement.createdAt,
              ),
            ),
          }))
          .sort((a, b) =>
            a.alreadyPaid === b.alreadyPaid
              ? a.distanceDays - b.distanceDays
              : a.alreadyPaid - b.alreadyPaid,
          ),
      };
    }),

  link: protectedProcedure
    .input(z.object({ investmentId: z.string(), statementId: z.string(), amount }))
    .mutation(async ({ ctx, input }) => {
      const investment = await getOwnedInvestment(ctx.db, ctx.user.id, input.investmentId);
      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const statement = await getOwnedStatement(ctx.db, ctx.user.id, input.statementId);
        const total = Math.abs(Number(statement.amount));
        if (total === 0) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'This statement has no amount' });
        }
        const links = await ctx.db
          .select({
            investmentId: investmentPayments.investmentId,
            amount: investmentPayments.amount,
          })
          .from(investmentPayments)
          .where(eq(investmentPayments.statementId, statement.id));
        if (links.some((link) => link.investmentId === investment.id)) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'This payment is already linked. Unlink it first to change the amount',
          });
        }
        const left = roundCurrency(
          total - links.reduce((sum, link) => sum + Number(link.amount), 0),
        );
        const value = Number(input.amount);
        if (value <= 0 || value > left + PAISA) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Only ${left} of this payment is left to link`,
          });
        }
        return queue(
          ctx.db
            .insert(investmentPayments)
            .values({
              userId: ctx.user.id,
              investmentId: investment.id,
              statementId: statement.id,
              amount: roundCurrency(value).toFixed(2),
            })
            .returning({ id: investmentPayments.id }),
        ).rows;
      });
    }),

  unlink: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      return ctx.db
        .delete(investmentPayments)
        .where(and(eq(investmentPayments.id, input.id), eq(investmentPayments.userId, ctx.user.id)))
        .returning({ id: investmentPayments.id });
    }),
});
