import { MS_PER_DAY, type SaleCurrency } from '@/types';

const PERCENT = 100;
const ODD_PRICE_RATIO = 0.3;
const QUARTERS_PER_YEAR = 4;
const DAYS_PER_YEAR = 365.25;
const MS_PER_YEAR = DAYS_PER_YEAR * MS_PER_DAY;

const isPositive = (value: number) => Number.isFinite(value) && value > 0;

export type SalePosition = {
  units: number;
  invested: number;
  currentValue: number | null;
  currency: SaleCurrency;
  fxRateToInr: number | null;
};

const inPositionCurrency = (amount: number, currency: SaleCurrency, position: SalePosition) => {
  if (currency === position.currency) {
    return amount;
  }
  if (position.fxRateToInr === null || position.fxRateToInr <= 0) {
    return null;
  }
  return currency === 'INR' ? amount / position.fxRateToInr : amount * position.fxRateToInr;
};

export const previewSale = (
  position: SalePosition,
  { amount, units, currency }: { amount: number; units: number | null; currency: SaleCurrency },
) => {
  const share = units === null || position.units <= 0 ? 1 : units / position.units;
  const value = inPositionCurrency(amount, currency, position);
  if (!isPositive(amount) || !isPositive(share) || share > 1 || value === null) {
    return null;
  }
  const cost = position.invested * share;
  const profit = value - cost;
  const expected = position.currentValue === null ? null : position.currentValue * share;
  const gap = expected === null || expected <= 0 ? null : value / expected - 1;
  return {
    valueInr:
      position.currency === 'USD' && position.fxRateToInr !== null
        ? value * position.fxRateToInr
        : value,
    profit,
    profitPercent: cost > 0 ? (profit / cost) * PERCENT : null,
    oddGapPercent: gap !== null && Math.abs(gap) > ODD_PRICE_RATIO ? gap * PERCENT : null,
  };
};

export const todaySaleValue = (
  position: SalePosition,
  { units, currency }: { units: number | null; currency: SaleCurrency },
) => {
  const share = units === null || position.units <= 0 ? 1 : units / position.units;
  if (position.currentValue === null || !isPositive(share) || share > 1) {
    return null;
  }
  const value = position.currentValue * share;
  if (currency === position.currency) {
    return value;
  }
  if (position.fxRateToInr === null || position.fxRateToInr <= 0) {
    return null;
  }
  return currency === 'INR' ? value * position.fxRateToInr : value / position.fxRateToInr;
};

export const fdMaturityValue = (
  principal: number,
  annualRate: number,
  from: Date,
  to: Date | null | undefined,
) => {
  if (
    !isPositive(principal) ||
    !isPositive(annualRate) ||
    to === null ||
    to === undefined ||
    to <= from
  ) {
    return null;
  }
  const years = (to.getTime() - from.getTime()) / MS_PER_YEAR;
  return principal * (1 + annualRate / PERCENT / QUARTERS_PER_YEAR) ** (QUARTERS_PER_YEAR * years);
};
