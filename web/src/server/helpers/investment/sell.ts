import { randomUUID } from 'node:crypto';

import { TRPCError } from '@trpc/server';
import { and, eq, lt, sql, sum } from 'drizzle-orm';

import { atomic, type Queue } from '@/db/atomic';
import { rounded } from '@/db/expressions';
import { investmentPayments, investments, statements } from '@/db/schema';
import type { Database } from '@/lib/db';
import { roundUnits, splitLot } from '@/lib/investment-lots';
import { isUnitBasedInvestment, normalizeInvestmentKind } from '@/lib/investments';
import type { SaleCurrency } from '@/types';

import { saleValueInInr } from './fx';
import { roundCurrency } from './payments';
import { startOfDay, USD_CURRENCY } from './shared';
import { getStockMarketFromInvestment, parseOptionalNumber } from './utils';

const toNumber = (value: string | null) => parseOptionalNumber(value) ?? 0;

const badRequest = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message });

const loadOwnedLot = async (db: Database, userId: string, investmentId: string) => {
  const rows = await db
    .select()
    .from(investments)
    .where(and(eq(investments.id, investmentId), eq(investments.userId, userId)));
  const lot = rows.at(0);
  if (lot === undefined) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' });
  }
  return lot;
};

const loadPurchasePayments = (db: Database, investmentId: string) =>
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
  db: Database,
  queue: Queue,
  userId: string,
  lotId: string,
  soldLotId: string,
  soldShare: number,
) => {
  for (const payment of await loadPurchasePayments(db, lotId)) {
    const total = Number(payment.amount);
    const moved = roundCurrency(total * soldShare);
    const left = roundCurrency(total - moved);
    if (moved > 0 && left > 0) {
      queue(
        db
          .update(investmentPayments)
          .set({ amount: left.toFixed(2) })
          .where(eq(investmentPayments.id, payment.id)),
      );
      queue(
        db.insert(investmentPayments).values({
          userId,
          investmentId: soldLotId,
          statementId: payment.statementId,
          amount: moved.toFixed(2),
        }),
      );
    }
  }
};

type Lot = typeof investments.$inferSelect;

const assertSaleDate = (lot: Lot, soldAt: Date) => {
  if (startOfDay(soldAt).getTime() < startOfDay(lot.investmentDate).getTime()) {
    throw badRequest('The sale cannot be before the investment date');
  }
};

const assertSaleCurrency = (lot: Lot, currency: SaleCurrency) => {
  if (currency === USD_CURRENCY && getStockMarketFromInvestment(lot) !== 'US') {
    throw badRequest('Only US stocks can be sold in dollars');
  }
};

export const closeInvestmentLot = (
  db: Database,
  userId: string,
  input: { id: string; closedAt: Date; closedAmount: string; currency: SaleCurrency },
) =>
  atomic(db, userId, async (queue) => {
    const lot = await loadOwnedLot(db, userId, input.id);
    if (lot.isClosed) {
      throw badRequest('This investment is already closed');
    }
    assertSaleCurrency(lot, input.currency);
    assertSaleDate(lot, input.closedAt);
    const closing = {
      isClosed: true,
      closedAt: input.closedAt,
      amount: await saleValueInInr(input.closedAmount, input.currency, input.closedAt),
    };
    return queue(
      db
        .update(investments)
        .set(closing)
        .where(eq(investments.id, lot.id))
        .returning({ id: investments.id }),
    ).rows;
  });

export const sellInvestmentUnits = (
  db: Database,
  userId: string,
  input: { id: string; units: string; soldAt: Date; amount: string; currency: SaleCurrency },
) =>
  atomic(db, userId, async (queue) => {
    const lot = await loadOwnedLot(db, userId, input.id);
    assertSaleCurrency(lot, input.currency);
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
    assertSaleDate(lot, input.soldAt);
    const closing = {
      isClosed: true,
      closedAt: input.soldAt,
      amount: await saleValueInInr(input.amount, input.currency, input.soldAt),
    };
    if (unitsSold === held) {
      queue(db.update(investments).set(closing).where(eq(investments.id, lot.id)));
      return () => ({ soldInvestmentId: lot.id, unitsSold, unitsLeft: 0 });
    }
    const { sold, left } = splitLot(
      { units: held, cost: toNumber(lot.investmentAmount) },
      unitsSold,
    );
    const soldLotId = randomUUID();
    queue(
      db.insert(investments).values({
        id: soldLotId,
        userId,
        investmentKind: lot.investmentKind,
        instrumentCode: lot.instrumentCode,
        stockMarket: lot.stockMarket,
        isRsu: false,
        investmentDate: lot.investmentDate,
        investmentAmount: sold.cost.toString(),
        units: sold.units.toString(),
        purchaseFxRate: lot.purchaseFxRate,
        soldFromId: lot.id,
        ...closing,
      }),
    );
    queue(
      db
        .update(investments)
        .set({ units: left.units.toString(), investmentAmount: left.cost.toString() })
        .where(eq(investments.id, lot.id)),
    );
    await splitPurchasePayments(db, queue, userId, lot.id, soldLotId, unitsSold / held);
    return () => ({ soldInvestmentId: soldLotId, unitsSold, unitsLeft: left.units });
  });

export const deleteInvestmentLot = (db: Database, userId: string, investmentId: string) =>
  atomic(db, userId, async (queue) => {
    const lot = await loadOwnedLot(db, userId, investmentId);
    if (lot.soldFromId !== null) {
      const source = await loadOwnedLot(db, userId, lot.soldFromId);
      queue(
        db
          .update(investments)
          .set({
            units: roundUnits(toNumber(source.units) + toNumber(lot.units)).toString(),
            investmentAmount: roundCurrency(
              toNumber(source.investmentAmount) + toNumber(lot.investmentAmount),
            ).toString(),
          })
          .where(eq(investments.id, source.id)),
      );
      for (const payment of await loadPurchasePayments(db, lot.id)) {
        queue(
          db
            .insert(investmentPayments)
            .values({
              userId,
              investmentId: source.id,
              statementId: payment.statementId,
              amount: payment.amount,
            })
            .onConflictDoUpdate({
              target: [investmentPayments.investmentId, investmentPayments.statementId],
              set: { amount: rounded(sql`${investmentPayments.amount} + excluded.amount`) },
            }),
        );
      }
    }
    return queue(
      db.delete(investments).where(eq(investments.id, lot.id)).returning({ id: investments.id }),
    ).rows;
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

export const loadSoldUnits = async (db: Database, investmentId: string) => {
  const rows = await db
    .select({ units: sum(investments.units) })
    .from(investments)
    .where(eq(investments.soldFromId, investmentId));
  return toNumber(rows.at(0)?.units ?? null);
};

export const changeInvestment = (
  db: Database,
  userId: string,
  investmentId: string,
  values: Partial<typeof investments.$inferInsert>,
) =>
  atomic(db, userId, (queue) =>
    Promise.resolve(
      queue(
        db
          .update(investments)
          .set(values)
          .where(and(eq(investments.id, investmentId), eq(investments.userId, userId)))
          .returning({ id: investments.id }),
      ).rows,
    ),
  );
