import { randomUUID } from 'node:crypto';

import {
  and,
  asc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { statementAttribute } from '@/db/attribute-sql';
import { alias, insertionOrder } from '@/db/dialect';
import { asText, totalOf } from '@/db/expressions';
import {
  bankAccount,
  investments,
  salaryBonuses,
  salaryComponents,
  salaryPaymentComponents,
  salaryPayments,
  salaryRevisionComponents,
  salaryRevisions,
  salaryTaxSettings,
  statements,
} from '@/db/schema';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import {
  buildRevisionSchedule,
  calculateIndiaNewRegimeTax,
  getFinancialYearRange,
  getFinancialYearStart,
  getSalaryLineTotals,
  matchRefundsToVests,
  MIDDAY_UTC_HOUR,
  reconcileSalaryTdsForecast,
  type SalaryScheduleComponent,
  stackIncomeTax,
} from '@/lib/salary';
import { getStatementAttributes } from '@/server/helpers/emi';
import { loadRsuIncome } from '@/server/helpers/investment/rsu';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import {
  createSalaryBonusSchema,
  createSalaryComponentSchema,
  EARLIEST_FINANCIAL_YEAR,
  LATEST_FINANCIAL_YEAR,
  createSalaryRevisionSchema,
  updateSalaryPaymentSchema,
  updateSalaryRevisionSchema,
  updateSalaryTaxSettingsSchema,
} from '@/types';

const financialYearInput = z.object({
  financialYearStart: z.number().int().min(EARLIEST_FINANCIAL_YEAR).max(LATEST_FINANCIAL_YEAR),
});
const monthKey = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
const paymentKey = (revisionId: string, periodStart: Date) =>
  `${revisionId}:${monthKey(periodStart)}`;
const SALARY_LAYER = 'salary';
const ESTIMATE_LAYER = 'estimate';
const DAY_KEY_LENGTH = 10;
const dayKey = (date: Date) => date.toISOString().slice(0, DAY_KEY_LENGTH);
const toNumber = (value: string | number | null) => (value === null ? 0 : Number(value));

const validateRevisionComponents = async (
  db: Database,
  userId: string,
  components: Array<{ componentId: string }>,
) => {
  const componentIds = components.map((component) => component.componentId);
  const uniqueComponentIds = new Set(componentIds);
  const ownedComponents = await db
    .select({ id: salaryComponents.id, frequency: salaryComponents.frequency })
    .from(salaryComponents)
    .where(and(eq(salaryComponents.userId, userId), inArray(salaryComponents.id, componentIds)));
  if (
    uniqueComponentIds.size !== componentIds.length ||
    ownedComponents.length !== componentIds.length ||
    ownedComponents.some((component) => component.frequency !== 'monthly')
  ) {
    throw new Error('Every revision component must be a unique monthly component owned by you');
  }
};

export const getSalaryPageData = instrumentedFunction(
  'getSalaryPageData',
  async (db: Database, userId: string, financialYearStart: number) => {
    const financialYear = getFinancialYearRange(financialYearStart);
    const credit = alias(statements, 'credit');
    const creditedAmount = db
      .select({ total: totalOf(credit.amount) })
      .from(credit)
      .where(
        and(
          eq(credit.userId, salaryPayments.userId),
          eq(sql`${credit.additionalAttributes}->>'salaryPaymentId'`, asText(salaryPayments.id)),
        ),
      );
    const [
      components,
      revisions,
      revisionAmounts,
      payments,
      paymentLines,
      bonuses,
      settingsRows,
      taxableStatementRows,
      epfoCredits,
      rsuVests,
    ] = await Promise.all([
      db
        .select()
        .from(salaryComponents)
        .where(eq(salaryComponents.userId, userId))
        .orderBy(asc(salaryComponents.createdAt), insertionOrder(salaryComponents)),
      db
        .select()
        .from(salaryRevisions)
        .where(eq(salaryRevisions.userId, userId))
        .orderBy(asc(salaryRevisions.effectiveFrom)),
      db
        .select({
          revisionId: salaryRevisionComponents.revisionId,
          componentId: salaryRevisionComponents.componentId,
          amount: salaryRevisionComponents.amount,
        })
        .from(salaryRevisionComponents)
        .innerJoin(salaryRevisions, eq(salaryRevisionComponents.revisionId, salaryRevisions.id))
        .where(eq(salaryRevisions.userId, userId))
        .orderBy(insertionOrder(salaryRevisionComponents)),
      db
        .select({
          ...getTableColumns(salaryPayments),
          statementAmount: sql<string | null>`(${creditedAmount})`,
        })
        .from(salaryPayments)
        .leftJoin(statements, eq(salaryPayments.statementId, statements.id))
        .where(eq(salaryPayments.userId, userId))
        .orderBy(asc(salaryPayments.periodStart)),
      db
        .select({
          id: salaryPaymentComponents.id,
          paymentId: salaryPaymentComponents.paymentId,
          componentId: salaryPaymentComponents.componentId,
          bonusId: salaryPaymentComponents.bonusId,
          name: salaryPaymentComponents.name,
          kind: salaryPaymentComponents.kind,
          classification: salaryPaymentComponents.classification,
          affectsTaxableIncome: salaryPaymentComponents.affectsTaxableIncome,
          amount: salaryPaymentComponents.amount,
        })
        .from(salaryPaymentComponents)
        .innerJoin(salaryPayments, eq(salaryPaymentComponents.paymentId, salaryPayments.id))
        .where(eq(salaryPayments.userId, userId))
        .orderBy(insertionOrder(salaryPaymentComponents)),
      db
        .select({
          id: salaryBonuses.id,
          componentId: salaryBonuses.componentId,
          expectedDate: salaryBonuses.expectedDate,
          estimatedAmount: salaryBonuses.estimatedAmount,
          actualAmount: salaryBonuses.actualAmount,
          notes: salaryBonuses.notes,
          createdAt: salaryBonuses.createdAt,
          componentName: salaryComponents.name,
          affectsTaxableIncome: salaryComponents.affectsTaxableIncome,
        })
        .from(salaryBonuses)
        .innerJoin(salaryComponents, eq(salaryBonuses.componentId, salaryComponents.id))
        .where(eq(salaryBonuses.userId, userId))
        .orderBy(asc(salaryBonuses.expectedDate)),
      db
        .select()
        .from(salaryTaxSettings)
        .where(
          and(
            eq(salaryTaxSettings.userId, userId),
            eq(salaryTaxSettings.financialYearStart, financialYearStart),
          ),
        )
        .limit(1),
      db
        .select({
          id: statements.id,
          createdAt: statements.createdAt,
          category: statements.category,
          creditedAmount: statements.amount,
          taxableAmount: statements.taxableAmount,
          accountName: bankAccount.accountName,
        })
        .from(statements)
        .leftJoin(salaryPayments, eq(salaryPayments.statementId, statements.id))
        .leftJoin(bankAccount, eq(bankAccount.id, statements.accountId))
        .where(
          and(
            eq(statements.userId, userId),
            gte(statements.createdAt, financialYear.start),
            lt(statements.createdAt, financialYear.end),
            isNotNull(statements.taxableAmount),
            isNull(salaryPayments.id),
            isNull(statementAttribute('salaryPaymentId')),
          ),
        )
        .orderBy(asc(statements.createdAt)),
      db
        .select({ salaryPaymentId: investments.salaryPaymentId })
        .from(investments)
        .where(and(eq(investments.userId, userId), isNotNull(investments.salaryPaymentId))),
      loadRsuIncome(db, userId),
    ]);

    const componentById = new Map(components.map((component) => [component.id, component]));
    const bonusesInYear = bonuses.filter(
      (bonus) =>
        bonus.expectedDate >= financialYear.start && bonus.expectedDate < financialYear.end,
    );
    const amountsByRevision = new Map<string, typeof revisionAmounts>();
    for (const amount of revisionAmounts) {
      const rows = amountsByRevision.get(amount.revisionId) ?? [];
      rows.push(amount);
      amountsByRevision.set(amount.revisionId, rows);
    }

    const scheduledRows = revisions.flatMap((revision, index) => {
      const scheduleComponents: SalaryScheduleComponent[] = (
        amountsByRevision.get(revision.id) ?? []
      ).flatMap((amount) => {
        const component = componentById.get(amount.componentId);
        if (component?.frequency !== 'monthly') {
          return [];
        }
        return [
          {
            componentId: component.id,
            name: component.name,
            kind: component.kind,
            classification: component.classification,
            amount: toNumber(amount.amount),
            affectsTaxableIncome: component.affectsTaxableIncome,
            proratable: component.proratable,
          },
        ];
      });
      return buildRevisionSchedule(
        {
          revisionId: revision.id,
          revisionName: revision.name,
          effectiveFrom: revision.effectiveFrom,
          effectiveUntil: revisions[index + 1]?.effectiveFrom ?? null,
          payDay: revision.payDay,
          payDateRule: revision.payDateRule,
          components: scheduleComponents,
        },
        financialYearStart,
      );
    });

    const paymentLinesByPayment = new Map<string, typeof paymentLines>();
    for (const line of paymentLines) {
      const rows = paymentLinesByPayment.get(line.paymentId) ?? [];
      rows.push(line);
      paymentLinesByPayment.set(line.paymentId, rows);
    }
    const paymentsBySchedule = new Map(
      payments.map((payment) => [paymentKey(payment.revisionId, payment.periodStart), payment]),
    );
    const revisionIdsWithPayments = new Set(payments.map((payment) => payment.revisionId));
    const unresolvedBonuses = bonusesInYear.filter((bonus) => bonus.actualAmount === null);
    const bonusTargetById = new Map(
      unresolvedBonuses.flatMap((bonus) => {
        const candidates = scheduledRows.filter(
          (row) => monthKey(row.periodStart) === monthKey(bonus.expectedDate),
        );
        const target = candidates
          .toSorted(
            (left, right) =>
              Math.abs(left.paymentDate.getTime() - bonus.expectedDate.getTime()) -
              Math.abs(right.paymentDate.getTime() - bonus.expectedDate.getTime()),
          )
          .at(0);
        return target === undefined
          ? []
          : ([[bonus.id, paymentKey(target.revisionId, target.periodStart)]] as const);
      }),
    );
    const now = new Date();
    const currentMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, MIDDAY_UTC_HOUR),
    );

    const baseRows = scheduledRows.map((scheduled) => {
      const actualPayment = paymentsBySchedule.get(
        paymentKey(scheduled.revisionId, scheduled.periodStart),
      );
      if (actualPayment !== undefined) {
        const lines = (paymentLinesByPayment.get(actualPayment.id) ?? []).map((line) => ({
          ...line,
          amount: toNumber(line.amount),
          proratable: false,
        }));
        return {
          ...scheduled,
          paymentId: actualPayment.id,
          statementId: actualPayment.statementId,
          statementAmount:
            actualPayment.statementAmount === null ? null : toNumber(actualPayment.statementAmount),
          paymentDate: actualPayment.paymentDate,
          daysPaid: actualPayment.daysPaid,
          daysInPeriod: actualPayment.daysInPeriod,
          notes: actualPayment.notes,
          status: 'actual' as const,
          components: lines,
          totals: getSalaryLineTotals(lines),
        };
      }

      const bonusLines = unresolvedBonuses
        .filter(
          (bonus) =>
            bonusTargetById.get(bonus.id) ===
            paymentKey(scheduled.revisionId, scheduled.periodStart),
        )
        .map((bonus) => ({
          componentId: bonus.componentId,
          bonusId: bonus.id,
          name: bonus.componentName,
          kind: 'earning' as const,
          classification: 'other' as const,
          amount: toNumber(bonus.estimatedAmount),
          affectsTaxableIncome: bonus.affectsTaxableIncome,
          proratable: false,
        }));
      const lines = [...scheduled.components, ...bonusLines];
      return {
        ...scheduled,
        paymentId: null,
        statementId: null,
        statementAmount: null,
        notes: null,
        status: scheduled.paymentDate < now ? ('awaiting' as const) : ('forecast' as const),
        components: lines,
        totals: getSalaryLineTotals(lines),
      };
    });

    const settings = settingsRows[0] ?? {
      userId,
      financialYearStart,
      standardDeduction: '75000',
      otherTaxableIncome: '0',
      otherDeductions: '0',
      updatedAt: new Date(),
    };
    const baseActualRows = baseRows.filter((row) => row.status === 'actual');
    const baseFutureRows = baseRows
      .filter((row) => row.status !== 'actual' && row.paymentDate >= now)
      .toSorted((left, right) => left.paymentDate.getTime() - right.paymentDate.getTime());
    const countedRows = [...baseActualRows, ...baseFutureRows];
    const vestsInYear = rsuVests.filter(
      (vest) => getFinancialYearStart(vest.vestDate) === financialYearStart,
    );
    const refunds = payments.flatMap((payment) => {
      const { taxRefund } = getSalaryLineTotals(
        (paymentLinesByPayment.get(payment.id) ?? []).map((line) => ({
          ...line,
          amount: toNumber(line.amount),
        })),
      );
      return taxRefund === 0 ? [] : [{ paymentDate: payment.paymentDate, amount: taxRefund }];
    });
    const { byVest: refundByVest, unmatched: otherRefunds } = matchRefundsToVests(
      refunds,
      rsuVests.filter((vest) => vest.isReleased),
    );
    const releasedVestTax = vestsInYear.reduce(
      (total, vest) => total + (vest.withheld ?? 0) - (refundByVest.get(vest.id) ?? 0),
      0,
    );
    const refundedInYear = otherRefunds
      .filter((refund) => getFinancialYearStart(refund.paymentDate) === financialYearStart)
      .reduce((total, refund) => total + refund.amount, 0);
    const annualTaxableIncome =
      countedRows.reduce((total, row) => total + row.totals.taxableIncome, 0) +
      vestsInYear.reduce((total, vest) => total + vest.gross, 0);
    const actualTds =
      baseActualRows.reduce((total, row) => total + row.totals.tds, 0) +
      releasedVestTax -
      refundedInYear;
    const statementTaxableIncome = taxableStatementRows.reduce(
      (total, statement) => total + toNumber(statement.taxableAmount),
      0,
    );
    const additionalEstimatedTaxableIncome = toNumber(settings.otherTaxableIncome);
    const outsideTaxableIncome = statementTaxableIncome + additionalEstimatedTaxableIncome;
    const salaryOnlyTaxSettings = {
      standardDeduction: toNumber(settings.standardDeduction),
      otherTaxableIncome: 0,
      otherDeductions: toNumber(settings.otherDeductions),
    };
    const salaryTax = calculateIndiaNewRegimeTax({
      salaryTaxableIncome: annualTaxableIncome,
      ...salaryOnlyTaxSettings,
    });
    const tax = calculateIndiaNewRegimeTax({
      salaryTaxableIncome: annualTaxableIncome,
      ...salaryOnlyTaxSettings,
      otherTaxableIncome: outsideTaxableIncome,
    });
    const estimatedOutsideIncomeTax = Number(
      Math.max(0, tax.totalTax - salaryTax.totalTax).toFixed(2),
    );
    const futureScheduleKeys = new Set(
      baseFutureRows.map((row) => paymentKey(row.revisionId, row.periodStart)),
    );
    const forecastBonuses = unresolvedBonuses.filter((bonus) => {
      const target = bonusTargetById.get(bonus.id);
      return target !== undefined && futureScheduleKeys.has(target);
    });
    const bonusLines = countedRows.flatMap((row) =>
      row.components.flatMap((line) =>
        'bonusId' in line && line.bonusId !== null && line.affectsTaxableIncome
          ? [
              {
                bonusId: line.bonusId,
                amount: line.kind === 'earning' ? line.amount : -line.amount,
              },
            ]
          : [],
      ),
    );
    const taxableByBonus = new Map<string, number>();
    for (const line of bonusLines) {
      taxableByBonus.set(line.bonusId, (taxableByBonus.get(line.bonusId) ?? 0) + line.amount);
    }
    const oneTimeSources = [
      ...bonusesInYear.map((bonus) => ({
        id: bonus.id,
        source: 'bonus' as const,
        name: bonus.componentName,
        date: bonus.expectedDate,
        isEstimate: bonus.actualAmount === null,
        gross: toNumber(bonus.actualAmount ?? bonus.estimatedAmount),
        taxable: taxableByBonus.get(bonus.id) ?? 0,
        withheld: null,
        refund: 0,
      })),
      ...vestsInYear.map((vest) => ({
        id: vest.id,
        source: 'rsu' as const,
        name: `${vest.instrumentCode} RSU · ${vest.units} ${vest.units === 1 ? 'share' : 'shares'}`,
        date: vest.vestDate,
        isEstimate: !vest.isReleased,
        gross: vest.gross,
        taxable: vest.gross,
        withheld: vest.withheld,
        refund: refundByVest.get(vest.id) ?? 0,
      })),
    ].toSorted((left, right) => left.date.getTime() - right.date.getTime());
    const oneTimeTaxable = oneTimeSources.reduce((total, income) => total + income.taxable, 0);
    const layers = stackIncomeTax(
      [
        { key: SALARY_LAYER, amount: annualTaxableIncome - oneTimeTaxable },
        ...oneTimeSources.map(({ id, taxable }) => ({ key: id, amount: taxable })),
        ...taxableStatementRows.map((statement) => ({
          key: statement.id,
          amount: toNumber(statement.taxableAmount),
        })),
        { key: ESTIMATE_LAYER, amount: additionalEstimatedTaxableIncome },
      ],
      salaryOnlyTaxSettings,
    );
    const taxByKey = new Map(layers.map((layer) => [layer.key, layer]));
    const oneTimeIncome = oneTimeSources.map((income) => ({
      ...income,
      tax: taxByKey.get(income.id)?.tax ?? 0,
    }));
    const insideKeys = new Set([SALARY_LAYER, ...oneTimeSources.map(({ id }) => id)]);
    const outsideLayers = layers.filter((layer) => !insideKeys.has(layer.key));
    const sourceById = new Map(oneTimeSources.map((income) => [income.id, income]));
    const taxLayers = [
      ...layers
        .filter((layer) => insideKeys.has(layer.key))
        .map((layer) => {
          const income = sourceById.get(layer.key);
          return {
            ...layer,
            name: income?.name ?? 'Fixed salary',
            date: income?.date ?? null,
            isEstimate: income?.isEstimate ?? false,
          };
        }),
      {
        key: 'outside',
        name: 'Outside income',
        date: null,
        isEstimate: false,
        amount: outsideTaxableIncome,
        from: outsideLayers[0].from,
        to: outsideLayers.at(-1)?.to ?? outsideLayers[0].from,
        tax: outsideLayers.reduce((total, layer) => total + layer.tax, 0),
      },
    ].filter((layer) => layer.amount !== 0);
    const forecastVestTax = oneTimeIncome
      .filter((income) => income.source === 'rsu' && income.isEstimate)
      .reduce((total, income) => total + income.tax, 0);
    const bonusTdsBySchedule = new Map<string, number>();
    for (const bonus of forecastBonuses) {
      const target = bonusTargetById.get(bonus.id);
      if (target !== undefined) {
        bonusTdsBySchedule.set(
          target,
          (bonusTdsBySchedule.get(target) ?? 0) + (taxByKey.get(bonus.id)?.tax ?? 0),
        );
      }
    }
    const tdsForecast = reconcileSalaryTdsForecast({
      annualTax: salaryTax.totalTax - forecastVestTax,
      actualTds,
      rows: baseFutureRows.map((row) => {
        const key = paymentKey(row.revisionId, row.periodStart);
        return {
          key,
          baseTds: row.totals.tds,
          bonusTds: bonusTdsBySchedule.get(key) ?? 0,
          reconciliationEligible: row.periodStart > currentMonthStart,
        };
      }),
    });
    const tdsForecastBySchedule = new Map(tdsForecast.map((row) => [row.key, row]));
    const rows = baseRows.map((row) => {
      const forecast = tdsForecastBySchedule.get(paymentKey(row.revisionId, row.periodStart));
      if (forecast === undefined) {
        return row;
      }
      const adjustments = [];
      if (forecast.bonusTds !== 0) {
        adjustments.push({
          componentId: null,
          bonusId: null,
          name: 'Estimated bonus TDS',
          kind: 'deduction' as const,
          classification: 'tax_withholding' as const,
          amount: forecast.bonusTds,
          affectsTaxableIncome: false,
          proratable: false,
          forecastAdjustment: 'bonus_tds' as const,
        });
      }
      if (forecast.reconciliation !== 0) {
        adjustments.push({
          componentId: null,
          bonusId: null,
          name:
            forecast.reconciliation > 0
              ? 'Estimated TDS balance adjustment'
              : 'Estimated TDS balance credit',
          kind: 'deduction' as const,
          classification: 'tax_withholding' as const,
          amount: forecast.reconciliation,
          affectsTaxableIncome: false,
          proratable: false,
          forecastAdjustment: 'year_end_reconciliation' as const,
        });
      }
      const adjustedComponents = [...row.components, ...adjustments];
      return {
        ...row,
        components: adjustedComponents,
        totals: getSalaryLineTotals(adjustedComponents),
      };
    });
    const actualRows = rows.filter((row) => row.status === 'actual');
    const futureRows = rows.filter((row) => row.status !== 'actual' && row.paymentDate >= now);
    const projectedTds =
      futureRows.reduce((total, row) => total + row.totals.tds, 0) + forecastVestTax;

    return {
      financialYearStart,
      components,
      revisions: revisions.map((revision) => ({
        ...revision,
        hasLinkedPayments: revisionIdsWithPayments.has(revision.id),
        components: (amountsByRevision.get(revision.id) ?? []).map((amount) => ({
          ...amount,
          component: componentById.get(amount.componentId) ?? null,
        })),
      })),
      bonuses: bonusesInYear,
      oneTimeIncome,
      taxLayers,
      taxableStatements: taxableStatementRows.map((statement) => ({
        ...statement,
        taxableAmount: statement.taxableAmount ?? '0',
        tax: taxByKey.get(statement.id)?.tax ?? 0,
      })),
      taxSettings: settings,
      rows,
      epfoCreditedPaymentIds: epfoCredits.flatMap(({ salaryPaymentId }) =>
        salaryPaymentId === null ? [] : [salaryPaymentId],
      ),
      summary: {
        actualReceived: actualRows.reduce((total, row) => total + row.totals.net, 0),
        actualTaxableIncome: actualRows.reduce((total, row) => total + row.totals.taxableIncome, 0),
        actualTds,
        actualPf: actualRows.reduce(
          (total, row) =>
            total +
            row.components
              .filter((line) => line.classification === 'provident_fund')
              .reduce((lineTotal, line) => lineTotal + line.amount, 0),
          0,
        ),
        statementTaxableIncome,
        additionalEstimatedTaxableIncome,
        outsideTaxableIncome,
        estimatedOutsideIncomeTax,
        projectedRemainingNet: futureRows.reduce((total, row) => total + row.totals.net, 0),
        projectedAnnualNet: [...actualRows, ...futureRows].reduce(
          (total, row) => total + row.totals.net,
          0,
        ),
        projectedAnnualTaxableIncome: annualTaxableIncome,
        projectedTds,
        projectedTotalTax: tax.totalTax,
        projectedSalaryTax: salaryTax.totalTax,
        projectedTaxBalance: Math.max(0, salaryTax.totalTax - actualTds),
        projectedYearEndTaxPayable: Math.max(0, tax.totalTax - actualTds - projectedTds),
        tax,
        salaryTax,
      },
    };
  },
);

export const salaryRouter = createTRPCRouter({
  getPageData: protectedProcedure
    .input(financialYearInput)
    .query(({ ctx, input }) => getSalaryPageData(ctx.db, ctx.user.id, input.financialYearStart)),

  getLinkCandidates: protectedProcedure
    .input(z.object({ statementDate: z.date() }))
    .query(async ({ ctx, input }) => {
      const data = await getSalaryPageData(
        ctx.db,
        ctx.user.id,
        getFinancialYearStart(input.statementDate),
      );
      const byDistance = data.rows.toSorted(
        (left, right) =>
          Math.abs(left.paymentDate.getTime() - input.statementDate.getTime()) -
          Math.abs(right.paymentDate.getTime() - input.statementDate.getTime()),
      );
      const period = byDistance.find((row) => row.status !== 'actual');
      const payment = byDistance.find((row) => row.status === 'actual');
      return [period, payment].filter((row) => row !== undefined);
    }),

  createComponent: protectedProcedure
    .input(createSalaryComponentSchema)
    .mutation(({ ctx, input }) =>
      ctx.db
        .insert(salaryComponents)
        .values({ userId: ctx.user.id, ...input })
        .returning(),
    ),

  deleteComponent: protectedProcedure
    .input(z.object({ id: z.uuidv4() }))
    .mutation(({ ctx, input }) =>
      ctx.db
        .delete(salaryComponents)
        .where(and(eq(salaryComponents.id, input.id), eq(salaryComponents.userId, ctx.user.id)))
        .returning({ id: salaryComponents.id }),
    ),

  createRevision: protectedProcedure
    .input(createSalaryRevisionSchema)
    .mutation(async ({ ctx, input }) => {
      await validateRevisionComponents(ctx.db, ctx.user.id, input.components);
      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const revisionId = randomUUID();
        const revision = queue(
          ctx.db
            .insert(salaryRevisions)
            .values({
              id: revisionId,
              userId: ctx.user.id,
              name: input.name,
              effectiveFrom: input.effectiveFrom,
              payDay: input.payDay,
              payDateRule: input.payDateRule,
            })
            .returning(),
        );
        queue(
          ctx.db.insert(salaryRevisionComponents).values(
            input.components.map((component) => ({
              revisionId,
              componentId: component.componentId,
              amount: component.amount,
            })),
          ),
        );
        return () => revision.rows()[0];
      });
    }),

  updateRevision: protectedProcedure
    .input(updateSalaryRevisionSchema)
    .mutation(async ({ ctx, input }) => {
      await validateRevisionComponents(ctx.db, ctx.user.id, input.components);
      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const existingRows = await ctx.db
          .select({ effectiveFrom: salaryRevisions.effectiveFrom })
          .from(salaryRevisions)
          .where(and(eq(salaryRevisions.id, input.id), eq(salaryRevisions.userId, ctx.user.id)))
          .limit(1);
        const existing = existingRows.at(0);
        if (existing === undefined) {
          throw new Error('Salary revision not found');
        }
        const linkedPayments = await ctx.db
          .select({ id: salaryPayments.id })
          .from(salaryPayments)
          .where(
            and(eq(salaryPayments.revisionId, input.id), eq(salaryPayments.userId, ctx.user.id)),
          )
          .limit(1);
        if (
          linkedPayments.length > 0 &&
          dayKey(existing.effectiveFrom) !== dayKey(input.effectiveFrom)
        ) {
          throw new Error(
            'The effective date of a revision with linked salary payments cannot be changed.',
          );
        }
        const revision = queue(
          ctx.db
            .update(salaryRevisions)
            .set({
              name: input.name,
              effectiveFrom: input.effectiveFrom,
              payDay: input.payDay,
              payDateRule: input.payDateRule,
            })
            .where(and(eq(salaryRevisions.id, input.id), eq(salaryRevisions.userId, ctx.user.id)))
            .returning(),
        );
        queue(
          ctx.db
            .delete(salaryRevisionComponents)
            .where(eq(salaryRevisionComponents.revisionId, input.id)),
        );
        queue(
          ctx.db.insert(salaryRevisionComponents).values(
            input.components.map((component) => ({
              revisionId: input.id,
              componentId: component.componentId,
              amount: component.amount,
            })),
          ),
        );
        return () => revision.rows()[0];
      });
    }),

  deleteRevision: protectedProcedure
    .input(z.object({ id: z.uuidv4() }))
    .mutation(({ ctx, input }) =>
      ctx.db
        .delete(salaryRevisions)
        .where(and(eq(salaryRevisions.id, input.id), eq(salaryRevisions.userId, ctx.user.id)))
        .returning({ id: salaryRevisions.id }),
    ),

  createBonus: protectedProcedure
    .input(createSalaryBonusSchema)
    .mutation(async ({ ctx, input }) => {
      const componentRows = await ctx.db
        .select({ id: salaryComponents.id, frequency: salaryComponents.frequency })
        .from(salaryComponents)
        .where(
          and(eq(salaryComponents.id, input.componentId), eq(salaryComponents.userId, ctx.user.id)),
        )
        .limit(1);
      const component = componentRows.at(0);
      if (component?.frequency !== 'one_time') {
        throw new Error('Choose a one-time salary component for a bonus');
      }
      return ctx.db
        .insert(salaryBonuses)
        .values({ userId: ctx.user.id, ...input, notes: input.notes ?? null })
        .returning();
    }),

  deleteBonus: protectedProcedure.input(z.object({ id: z.uuidv4() })).mutation(({ ctx, input }) =>
    ctx.db
      .delete(salaryBonuses)
      .where(and(eq(salaryBonuses.id, input.id), eq(salaryBonuses.userId, ctx.user.id)))
      .returning({ id: salaryBonuses.id }),
  ),

  updateTaxSettings: protectedProcedure
    .input(updateSalaryTaxSettingsSchema)
    .mutation(({ ctx, input }) =>
      ctx.db
        .insert(salaryTaxSettings)
        .values({ userId: ctx.user.id, ...input, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [salaryTaxSettings.userId, salaryTaxSettings.financialYearStart],
          set: {
            standardDeduction: input.standardDeduction,
            otherTaxableIncome: input.otherTaxableIncome,
            otherDeductions: input.otherDeductions,
            updatedAt: new Date(),
          },
        })
        .returning(),
    ),

  linkStatement: protectedProcedure
    .input(
      z.object({
        statementId: z.uuidv4(),
        revisionId: z.uuidv4(),
        periodStart: z.date(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const data = await getSalaryPageData(
        ctx.db,
        ctx.user.id,
        getFinancialYearStart(input.periodStart),
      );
      const candidate = data.rows.find(
        (row) =>
          row.revisionId === input.revisionId &&
          monthKey(row.periodStart) === monthKey(input.periodStart) &&
          row.status !== 'actual',
      );
      if (candidate === undefined) {
        throw new Error('Salary period not found or already linked');
      }

      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const statement = await getStatementAttributes(ctx.db, ctx.user.id, input.statementId);
        const { attributes } = statement;
        if (
          attributes.recurringPaymentId !== undefined ||
          attributes.emiId !== undefined ||
          attributes.salaryPaymentId !== undefined
        ) {
          throw new Error('This statement is already linked');
        }
        const paymentId = randomUUID();
        const payment = queue(
          ctx.db
            .insert(salaryPayments)
            .values({
              id: paymentId,
              userId: ctx.user.id,
              revisionId: input.revisionId,
              statementId: input.statementId,
              periodStart: candidate.periodStart,
              paymentDate: statement.createdAt,
              daysPaid: candidate.daysPaid,
              daysInPeriod: candidate.daysInPeriod,
            })
            .returning(),
        );
        queue(
          ctx.db.insert(salaryPaymentComponents).values(
            candidate.components.map((component) => ({
              paymentId,
              componentId: component.componentId,
              bonusId: 'bonusId' in component ? (component.bonusId ?? null) : null,
              name: component.name,
              kind: component.kind,
              classification: component.classification,
              affectsTaxableIncome: component.affectsTaxableIncome,
              amount: String(component.amount),
            })),
          ),
        );
        for (const component of candidate.components) {
          if ('bonusId' in component && component.bonusId !== null) {
            queue(
              ctx.db
                .update(salaryBonuses)
                .set({ actualAmount: String(component.amount) })
                .where(
                  and(
                    eq(salaryBonuses.id, component.bonusId),
                    eq(salaryBonuses.userId, ctx.user.id),
                  ),
                ),
            );
          }
        }
        queue(
          ctx.db
            .update(statements)
            .set({
              additionalAttributes: { ...attributes, salaryPaymentId: paymentId },
              taxableAmount: null,
            })
            .where(and(eq(statements.id, input.statementId), eq(statements.userId, ctx.user.id))),
        );
        return () => payment.rows()[0];
      });
    }),

  addStatementToPayment: protectedProcedure
    .input(z.object({ statementId: z.uuidv4(), paymentId: z.uuidv4() }))
    .mutation(({ ctx, input }) =>
      atomic(ctx.db, ctx.user.id, async (queue) => {
        const statement = await getStatementAttributes(ctx.db, ctx.user.id, input.statementId);
        const { attributes } = statement;
        if (
          attributes.recurringPaymentId !== undefined ||
          attributes.emiId !== undefined ||
          attributes.salaryPaymentId !== undefined
        ) {
          throw new Error('This statement is already linked');
        }
        const payments = await ctx.db
          .select({ id: salaryPayments.id })
          .from(salaryPayments)
          .where(
            and(eq(salaryPayments.id, input.paymentId), eq(salaryPayments.userId, ctx.user.id)),
          )
          .limit(1);
        if (payments.length === 0) {
          throw new Error('Salary payment not found or access denied');
        }
        queue(
          ctx.db
            .update(statements)
            .set({
              additionalAttributes: { ...attributes, salaryPaymentId: input.paymentId },
              taxableAmount: null,
            })
            .where(and(eq(statements.id, input.statementId), eq(statements.userId, ctx.user.id))),
        );
        return () => ({ success: true });
      }),
    ),

  unlinkStatement: protectedProcedure
    .input(z.object({ statementId: z.uuidv4() }))
    .mutation(({ ctx, input }) =>
      atomic(ctx.db, ctx.user.id, async (queue) => {
        const statement = await getStatementAttributes(ctx.db, ctx.user.id, input.statementId);
        const { attributes } = statement;
        const paymentId = attributes.salaryPaymentId;
        if (typeof paymentId !== 'string') {
          throw new Error('Statement is not linked to a salary payment');
        }
        const { salaryPaymentId: _removed, ...remainingAttributes } = attributes;
        const otherCredits = await ctx.db
          .select({ id: statements.id, createdAt: statements.createdAt })
          .from(statements)
          .where(
            and(
              eq(statements.userId, ctx.user.id),
              eq(statementAttribute('salaryPaymentId'), paymentId),
              ne(statements.id, input.statementId),
            ),
          )
          .orderBy(asc(statements.createdAt));
        const remaining = otherCredits.at(0);
        if (remaining !== undefined) {
          queue(
            ctx.db
              .update(salaryPayments)
              .set({ statementId: remaining.id, paymentDate: remaining.createdAt })
              .where(
                and(
                  eq(salaryPayments.id, paymentId),
                  eq(salaryPayments.userId, ctx.user.id),
                  eq(salaryPayments.statementId, input.statementId),
                ),
              ),
          );
          queue(
            ctx.db
              .update(statements)
              .set({ additionalAttributes: remainingAttributes })
              .where(and(eq(statements.id, input.statementId), eq(statements.userId, ctx.user.id))),
          );
          return () => ({ success: true });
        }
        const linkedBonusLines = await ctx.db
          .select({ bonusId: salaryPaymentComponents.bonusId })
          .from(salaryPaymentComponents)
          .innerJoin(salaryPayments, eq(salaryPaymentComponents.paymentId, salaryPayments.id))
          .where(and(eq(salaryPayments.id, paymentId), eq(salaryPayments.userId, ctx.user.id)));
        const bonusIds = linkedBonusLines.flatMap((line) =>
          line.bonusId === null ? [] : [line.bonusId],
        );
        if (bonusIds.length > 0) {
          queue(
            ctx.db
              .update(salaryBonuses)
              .set({ actualAmount: null })
              .where(
                and(eq(salaryBonuses.userId, ctx.user.id), inArray(salaryBonuses.id, bonusIds)),
              ),
          );
        }
        queue(
          ctx.db
            .delete(salaryPayments)
            .where(and(eq(salaryPayments.id, paymentId), eq(salaryPayments.userId, ctx.user.id))),
        );
        queue(
          ctx.db
            .update(statements)
            .set({ additionalAttributes: remainingAttributes })
            .where(and(eq(statements.id, input.statementId), eq(statements.userId, ctx.user.id))),
        );
        return () => ({ success: true });
      }),
    ),

  updatePayment: protectedProcedure
    .input(updateSalaryPaymentSchema)
    .mutation(async ({ ctx, input }) => {
      const paymentRows = await ctx.db
        .select({ id: salaryPayments.id })
        .from(salaryPayments)
        .where(and(eq(salaryPayments.id, input.paymentId), eq(salaryPayments.userId, ctx.user.id)))
        .limit(1);
      const payment = paymentRows.at(0);
      if (payment === undefined) {
        throw new Error('Salary payment not found or access denied');
      }
      const componentIds = input.lines.flatMap((line) =>
        line.componentId === null ? [] : [line.componentId],
      );
      if (componentIds.length > 0) {
        const owned = await ctx.db
          .select({ id: salaryComponents.id })
          .from(salaryComponents)
          .where(
            and(
              eq(salaryComponents.userId, ctx.user.id),
              inArray(salaryComponents.id, componentIds),
            ),
          );
        if (owned.length !== new Set(componentIds).size) {
          throw new Error('One or more salary components are invalid');
        }
      }
      const bonusIds = input.lines.flatMap((line) => (line.bonusId === null ? [] : [line.bonusId]));
      if (bonusIds.length > 0) {
        const owned = await ctx.db
          .select({ id: salaryBonuses.id })
          .from(salaryBonuses)
          .where(and(eq(salaryBonuses.userId, ctx.user.id), inArray(salaryBonuses.id, bonusIds)));
        if (owned.length !== new Set(bonusIds).size) {
          throw new Error('One or more bonuses are invalid');
        }
      }

      return atomic(ctx.db, ctx.user.id, async (queue) => {
        const oldBonusRows = await ctx.db
          .select({ bonusId: salaryPaymentComponents.bonusId })
          .from(salaryPaymentComponents)
          .where(eq(salaryPaymentComponents.paymentId, input.paymentId));
        const oldBonusIds = oldBonusRows.flatMap((line) =>
          line.bonusId === null ? [] : [line.bonusId],
        );
        if (oldBonusIds.length > 0) {
          queue(
            ctx.db
              .update(salaryBonuses)
              .set({ actualAmount: null })
              .where(
                and(eq(salaryBonuses.userId, ctx.user.id), inArray(salaryBonuses.id, oldBonusIds)),
              ),
          );
        }
        queue(
          ctx.db
            .update(salaryPayments)
            .set({
              paymentDate: input.paymentDate,
              daysPaid: input.daysPaid,
              daysInPeriod: input.daysInPeriod,
              notes: input.notes,
            })
            .where(eq(salaryPayments.id, input.paymentId)),
        );
        queue(
          ctx.db
            .delete(salaryPaymentComponents)
            .where(eq(salaryPaymentComponents.paymentId, input.paymentId)),
        );
        queue(
          ctx.db.insert(salaryPaymentComponents).values(
            input.lines.map((line) => ({
              paymentId: input.paymentId,
              ...line,
            })),
          ),
        );
        for (const line of input.lines) {
          if (line.bonusId !== null) {
            queue(
              ctx.db
                .update(salaryBonuses)
                .set({ actualAmount: line.amount })
                .where(
                  and(eq(salaryBonuses.id, line.bonusId), eq(salaryBonuses.userId, ctx.user.id)),
                ),
            );
          }
        }
        return () => ({ success: true });
      });
    }),
});
