import { TRPCError } from '@trpc/server';
import { and, eq, lt, sql, sum } from 'drizzle-orm';

import { investmentPayments, investments, statements } from '@/db/schema';
import type { Database } from '@/lib/db';
import { roundUnits, splitLot } from '@/lib/investment-lots';
import { isUnitBasedInvestment, normalizeInvestmentKind } from '@/lib/investments';

import { roundCurrency } from './payments';
import { startOfDay } from './shared';
import { parseOptionalNumber } from './utils';

type Executor = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

const toNumber = (value: string | null) => parseOptionalNumber(value) ?? 0;

const badRequest = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message });

const loadOwnedLot = async (db: Executor, userId: string, investmentId: string) => {
  const rows = await db
    .select()
    .from(investments)
    .where(and(eq(investments.id, investmentId), eq(investments.userId, userId)))
    .for('update');
  const lot = rows.at(0);
  if (lot === undefined) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' });
  }
  return lot;
};

const loadPurchasePayments = (db: Executor, investmentId: string) =>
  db
    .select({
      id: investmentPayments.id,
      statementId: investmentPayments.statementId,
      amount: investmentPayments.amount,
    })
    .from(investmentPayments)
    .innerJoin(statements, eq(statements.id, investmentPayments.statementId))
    .where(and(eq(investmentPayments.investmentId, investmentId), lt(statements.amount, '0')));

const splitPurchasePayments = async (
  tx: Executor,
  userId: string,
  lotId: string,
  soldLotId: string,
  soldShare: number,
) => {
  for (const payment of await loadPurchasePayments(tx, lotId)) {
    const total = Number(payment.amount);
    const moved = roundCurrency(total * soldShare);
    const left = roundCurrency(total - moved);
    if (moved > 0 && left > 0) {
      await tx
        .update(investmentPayments)
        .set({ amount: left.toFixed(2) })
        .where(eq(investmentPayments.id, payment.id));
      await tx.insert(investmentPayments).values({
        userId,
        investmentId: soldLotId,
        statementId: payment.statementId,
        amount: moved.toFixed(2),
      });
    }
  }
};

export const sellInvestmentUnits = (
  db: Database,
  userId: string,
  input: { id: string; units: string; soldAt: Date; amount: string },
) =>
  db.transaction(async (tx) => {
    const lot = await loadOwnedLot(tx, userId, input.id);
    const held = toNumber(lot.units);
    const unitsSold = roundUnits(Number(input.units));
    if (lot.isClosed) {
      throw badRequest('This investment is already closed');
    }
    if (lot.isRsu) {
      throw badRequest('Unvested RSUs cannot be sold. Sell from the released shares');
    }
    if (!isUnitBasedInvestment(normalizeInvestmentKind(lot.investmentKind)) || held <= 0) {
      throw badRequest('Only investments held in units can be sold in part');
    }
    if (unitsSold <= 0 || unitsSold > held) {
      throw badRequest(`Enter between 0 and ${held} units`);
    }
    if (startOfDay(input.soldAt).getTime() < startOfDay(lot.investmentDate).getTime()) {
      throw badRequest('The sale cannot be before the investment date');
    }
    const closing = { isClosed: true, closedAt: input.soldAt, amount: input.amount };
    if (unitsSold === held) {
      await tx.update(investments).set(closing).where(eq(investments.id, lot.id));
      return { soldInvestmentId: lot.id, unitsSold, unitsLeft: 0 };
    }
    const { sold, left } = splitLot(
      { units: held, cost: toNumber(lot.investmentAmount) },
      unitsSold,
    );
    const [soldLot] = await tx
      .insert(investments)
      .values({
        userId,
        investmentKind: lot.investmentKind,
        instrumentCode: lot.instrumentCode,
        stockMarket: lot.stockMarket,
        isRsu: false,
        investmentDate: lot.investmentDate,
        investmentAmount: sold.cost.toString(),
        units: sold.units.toString(),
        soldFromId: lot.id,
        ...closing,
      })
      .returning({ id: investments.id });
    await tx
      .update(investments)
      .set({ units: left.units.toString(), investmentAmount: left.cost.toString() })
      .where(eq(investments.id, lot.id));
    await splitPurchasePayments(tx, userId, lot.id, soldLot.id, unitsSold / held);
    return { soldInvestmentId: soldLot.id, unitsSold, unitsLeft: left.units };
  });

export const deleteInvestmentLot = (db: Database, userId: string, investmentId: string) =>
  db.transaction(async (tx) => {
    const lot = await loadOwnedLot(tx, userId, investmentId);
    if (lot.soldFromId !== null) {
      const source = await loadOwnedLot(tx, userId, lot.soldFromId);
      await tx
        .update(investments)
        .set({
          units: roundUnits(toNumber(source.units) + toNumber(lot.units)).toString(),
          investmentAmount: roundCurrency(
            toNumber(source.investmentAmount) + toNumber(lot.investmentAmount),
          ).toString(),
        })
        .where(eq(investments.id, source.id));
      for (const payment of await loadPurchasePayments(tx, lot.id)) {
        await tx
          .insert(investmentPayments)
          .values({
            userId,
            investmentId: source.id,
            statementId: payment.statementId,
            amount: payment.amount,
          })
          .onConflictDoUpdate({
            target: [investmentPayments.investmentId, investmentPayments.statementId],
            set: { amount: sql`${investmentPayments.amount} + excluded.amount` },
          });
      }
    }
    return tx
      .delete(investments)
      .where(eq(investments.id, lot.id))
      .returning({ id: investments.id });
  });

export const assertNotSoldLot = async (db: Database, userId: string, investmentId: string) => {
  const rows = await db
    .select({ soldFromId: investments.soldFromId })
    .from(investments)
    .where(and(eq(investments.id, investmentId), eq(investments.userId, userId)));
  if ((rows.at(0)?.soldFromId ?? null) !== null) {
    throw badRequest('This is a recorded sale. Delete it and sell the units again to change it');
  }
};

export const loadSoldUnits = async (db: Executor, investmentId: string) => {
  const rows = await db
    .select({ units: sum(investments.units) })
    .from(investments)
    .where(eq(investments.soldFromId, investmentId));
  return toNumber(rows.at(0)?.units ?? null);
};
