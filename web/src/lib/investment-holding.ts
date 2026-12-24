import { type InvestmentKindValue, type StockMarketValue } from '@/lib/investments';

import { toViewValue } from './investment-selection';

const MS_PER_DAY = 86_400_000;
const DAYS_PER_YEAR = 365;
const PERCENT = 100;

export const daysHeld = (firstInvestedAt: Date | null, now = new Date()) =>
  firstInvestedAt === null
    ? null
    : Math.max(Math.floor((now.getTime() - firstInvestedAt.getTime()) / MS_PER_DAY), 0);

export const heldUnderAYear = (firstInvestedAt: Date | null, now = new Date()) => {
  const days = daysHeld(firstInvestedAt, now);
  return days !== null && days < DAYS_PER_YEAR;
};

export const unitsText = (units: number) => `${units} ${units === 1 ? 'unit' : 'units'}`;

type SoldPosition = {
  isClosedPosition: boolean;
  normalizedKind: InvestmentKindValue;
  normalizedStockMarket: StockMarketValue | null;
  instrumentCode: string | null;
  isRsuPosition: boolean;
  units: string | null;
  investedAmountDisplay: number;
  valuationAmountDisplay: number | null;
};

type HoldingRow = {
  kind: InvestmentKindValue;
  code: string;
  stockMarket: StockMarketValue | null;
  isRsu: boolean;
};

export const toSoldHolding = <Row extends HoldingRow>(row: Row, positions: SoldPosition[]) => {
  const key = toViewValue(row.kind, row.code, row.stockMarket, row.isRsu);
  const sold = positions.filter(
    (position) =>
      position.isClosedPosition &&
      toViewValue(
        position.normalizedKind,
        position.instrumentCode?.trim() ?? '',
        position.normalizedStockMarket,
        position.isRsuPosition,
      ) === key,
  );
  const units = sold.reduce((sum, position) => sum + Number(position.units ?? 0), 0);
  const investedAmount = sold.reduce((sum, position) => sum + position.investedAmountDisplay, 0);
  const valuationAmount = sold.reduce(
    (sum, position) => sum + (position.valuationAmountDisplay ?? position.investedAmountDisplay),
    0,
  );
  const pnl = valuationAmount - investedAmount;
  return {
    ...row,
    units,
    investedAmount,
    valuationAmount,
    pnl,
    pnlPercentage: investedAmount === 0 ? null : (pnl / investedAmount) * PERCENT,
    averageBuyPrice: units > 0 ? investedAmount / units : null,
    currentUnitPrice: units > 0 ? valuationAmount / units : null,
    dayChange: 0,
    dayChangePercentage: null,
    xirr: null,
    firstInvestedAt: null,
  };
};

export const todayChange = ({
  others,
  fundsAtNav,
  fundsEstimate,
  navDay,
  estimateDay,
}: {
  others: number;
  fundsAtNav: number;
  fundsEstimate: number | null;
  navDay: string | null;
  estimateDay: string | null;
}) => {
  const usesEstimate =
    fundsEstimate !== null && estimateDay !== null && (navDay === null || estimateDay > navDay);
  return {
    value: others + (usesEstimate ? fundsEstimate : fundsAtNav),
    isEstimate: usesEstimate,
    day: usesEstimate ? estimateDay : navDay,
  };
};
