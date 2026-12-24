import { expect, test } from 'vitest';

import {
  buildRevisionSchedule,
  calculateIndiaNewRegimeTax,
  getEstimatedPayDate,
  getSalaryLineTotals,
  hasMaterialSalaryNetMismatch,
  matchRefundsToVests,
  reconcileSalaryTdsForecast,
  stackIncomeTax,
} from './salary';

test('a revision with no components schedules no pay, so gaps between jobs stay empty', () => {
  expect(
    buildRevisionSchedule(
      {
        revisionId: 'gap',
        revisionName: 'No salary',
        effectiveFrom: new Date(Date.UTC(2025, 6, 1, 12)),
        effectiveUntil: new Date(Date.UTC(2025, 8, 10, 12)),
        payDay: 25,
        payDateRule: 'previous_weekday',
        components: [],
      },
      2025,
    ),
  ).toEqual([]);
});

test('prorates only proratable components across a partial first month', () => {
  const [april] = buildRevisionSchedule(
    {
      revisionId: 'revision',
      revisionName: 'Joining salary',
      effectiveFrom: new Date(Date.UTC(2026, 3, 11, 12)),
      effectiveUntil: new Date(Date.UTC(2026, 4, 1, 12)),
      payDay: 25,
      payDateRule: 'previous_weekday',
      components: [
        {
          componentId: 'basic',
          name: 'Basic',
          kind: 'earning',
          classification: 'regular',
          amount: 30_000,
          affectsTaxableIncome: true,
          proratable: true,
        },
        {
          componentId: 'allowance',
          name: 'Joining allowance',
          kind: 'earning',
          classification: 'other',
          amount: 1_000,
          affectsTaxableIncome: true,
          proratable: false,
        },
      ],
    },
    2026,
  );

  expect(april.daysPaid).toBe(20);
  expect(april.daysInPeriod).toBe(30);
  expect(april.components[0]?.amount).toBe(20_000);
  expect(april.components[1]?.amount).toBe(1_000);
});

test('moves an estimated weekend pay date to the previous weekday', () => {
  const payDate = getEstimatedPayDate(2026, 6, 25, 'previous_weekday');
  expect(payDate.toISOString().slice(0, 10)).toBe('2026-07-24');
});

test('calculates net, deductions, and taxable salary independently', () => {
  expect(
    getSalaryLineTotals([
      {
        kind: 'earning',
        classification: 'regular',
        amount: 100_000,
        affectsTaxableIncome: true,
      },
      {
        kind: 'deduction',
        classification: 'tax_withholding',
        amount: 10_000,
        affectsTaxableIncome: false,
      },
      {
        kind: 'deduction',
        classification: 'other',
        amount: 2_000,
        affectsTaxableIncome: true,
      },
    ]),
  ).toStrictEqual({
    earnings: 100_000,
    deductions: 12_000,
    net: 88_000,
    taxableIncome: 98_000,
    tds: 10_000,
    taxRefund: 0,
  });
});

test('adds bonus TDS in its month and spreads the tax balance across eligible months', () => {
  const rows = reconcileSalaryTdsForecast({
    annualTax: 267_980.5,
    actualTds: 60_234,
    rows: [
      {
        key: 'september',
        baseTds: 11_700,
        bonusTds: 74_500.1,
        reconciliationEligible: false,
      },
      { key: 'october', baseTds: 11_700, bonusTds: 25_480, reconciliationEligible: true },
      { key: 'november', baseTds: 11_700, bonusTds: 0, reconciliationEligible: true },
      { key: 'december', baseTds: 11_700, bonusTds: 0, reconciliationEligible: true },
      { key: 'january', baseTds: 11_700, bonusTds: 0, reconciliationEligible: true },
      { key: 'february', baseTds: 11_700, bonusTds: 0, reconciliationEligible: true },
      { key: 'march', baseTds: 11_700, bonusTds: 0, reconciliationEligible: true },
    ],
  });

  expect(rows[0]?.estimatedTds).toBeCloseTo(86_200.1, 2);
  expect(rows[0]?.reconciliation).toBe(0);
  expect(rows.slice(1).map((row) => row.reconciliation)).toStrictEqual([
    4_311.07, 4_311.07, 4_311.07, 4_311.07, 4_311.06, 4_311.06,
  ]);
  expect(rows[1]?.estimatedTds).toBeCloseTo(41_491.07, 2);
  expect(rows.at(-1)?.estimatedTds).toBeCloseTo(16_011.06, 2);
  expect(
    Math.round(rows.reduce((total, row) => total + row.estimatedTds, 60_234) * 100) / 100,
  ).toBe(267_980.5);
});

test('represents a downward TDS reconciliation as a reduced deduction', () => {
  expect(
    getSalaryLineTotals([
      {
        kind: 'earning',
        classification: 'regular',
        amount: 145_833,
        affectsTaxableIncome: true,
      },
      {
        kind: 'deduction',
        classification: 'provident_fund',
        amount: 8_950,
        affectsTaxableIncome: false,
      },
      {
        kind: 'deduction',
        classification: 'tax_withholding',
        amount: 11_700,
        affectsTaxableIncome: false,
      },
      {
        kind: 'deduction',
        classification: 'tax_withholding',
        amount: -1_433.54,
        affectsTaxableIncome: false,
      },
    ]),
  ).toStrictEqual({
    earnings: 145_833,
    deductions: 19_216.46,
    taxableIncome: 145_833,
    net: 126_616.54,
    tds: 10_266.46,
    taxRefund: 0,
  });
});

test('ignores small salary rounding differences up to ten rupees', () => {
  expect(hasMaterialSalaryNetMismatch(124_898, 124_897.54)).toBe(false);
  expect(hasMaterialSalaryNetMismatch(100_010, 100_000)).toBe(false);
  expect(hasMaterialSalaryNetMismatch(100_010.01, 100_000)).toBe(true);
  expect(hasMaterialSalaryNetMismatch(null, 100_000)).toBe(false);
});

test('applies the new-regime rebate at twelve lakh taxable income', () => {
  const tax = calculateIndiaNewRegimeTax({ salaryTaxableIncome: 1_275_000 });
  expect(tax.taxableIncome).toBe(1_200_000);
  expect(tax.totalTax).toBe(0);
});

test('taxes bonus income at the marginal slab after regular salary', () => {
  const regular = calculateIndiaNewRegimeTax({ salaryTaxableIncome: 1_675_000 });
  const withBonus = calculateIndiaNewRegimeTax({ salaryTaxableIncome: 1_775_000 });
  expect(regular.taxableIncome).toBe(1_600_000);
  expect(regular.slabs.map(({ taxableAmount, tax }) => ({ taxableAmount, tax }))).toStrictEqual([
    { taxableAmount: 400_000, tax: 0 },
    { taxableAmount: 400_000, tax: 20_000 },
    { taxableAmount: 400_000, tax: 40_000 },
    { taxableAmount: 400_000, tax: 60_000 },
    { taxableAmount: 0, tax: 0 },
    { taxableAmount: 0, tax: 0 },
    { taxableAmount: 0, tax: 0 },
  ]);
  expect(regular.totalTax).toBe(124_800);
  expect(withBonus.totalTax - regular.totalTax).toBe(20_800);
});

test('calculates outside income as incremental tax above salary tax', () => {
  const salaryTax = calculateIndiaNewRegimeTax({ salaryTaxableIncome: 2_305_694.24 });
  const totalTax = calculateIndiaNewRegimeTax({
    salaryTaxableIncome: 2_305_694.24,
    otherTaxableIncome: 10.11,
  });

  expect(salaryTax.totalTax).toBeCloseTo(267_980.5, 2);
  expect(totalTax.totalTax).toBeCloseTo(267_983.13, 2);
  expect(Number((totalTax.totalTax - salaryTax.totalTax).toFixed(2))).toBeCloseTo(2.63, 2);
});

test('stacks income so each part is taxed on top of the ones before it', () => {
  const layers = stackIncomeTax([
    { key: 'salary', amount: 1_864_614.54 },
    { key: 'bonus', amount: 325_000 },
    { key: 'performance', amount: 98_000 },
    { key: 'rsu', amount: 676_446.55 },
  ]);
  expect(layers.map((layer) => layer.tax)).toStrictEqual([
    164_239.82, 73_559.96, 25_480, 201_307.28,
  ]);
  expect(layers.at(0)?.to).toBeCloseTo(1_789_614.54, 2);
  expect(layers.at(-1)).toMatchObject({ from: 2_212_614.54, to: 2_889_061.09 });
});

test('a tax refund in a payslip belongs to the latest vest before it', () => {
  const vests = [
    { id: 'november', vestDate: new Date('2026-11-10') },
    { id: 'february', vestDate: new Date('2027-02-10') },
  ];
  const { byVest, unmatched } = matchRefundsToVests(
    [
      { paymentDate: new Date('2026-10-24'), amount: 10 },
      { paymentDate: new Date('2026-12-24'), amount: 55_106.58 },
      { paymentDate: new Date('2027-03-25'), amount: 16_144 },
    ],
    vests,
  );
  expect([...byVest]).toStrictEqual([
    ['november', 55_106.58],
    ['february', 16_144],
  ]);
  expect(unmatched.map((refund) => refund.amount)).toStrictEqual([10]);
});
