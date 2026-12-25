import { TRPCError } from '@trpc/server';
import { subDays } from 'date-fns';

import { normalizeStockMarket } from '@/lib/investments';

import { getUsdInrRate } from './fx';
import { readStoredPrices } from './market-cache';
import { roundCurrency } from './payments';
import { getFxRateToInrFromHistory } from './shared';
import { parseOptionalNumber } from './utils';

const FX_KEY = 'fx:USDINR';
const FX_LOOKBACK_DAYS = 7;

type Lot = {
  kind: string;
  stockMarket: string | null;
  investmentDate: Date;
  investmentAmount: string;
  purchaseFxRate: string | null;
};

const isUsLot = (lot: Lot) =>
  lot.kind === 'stocks' && normalizeStockMarket(lot.stockMarket) === 'US';

export const withInvestedInr = async <Row extends Lot>(rows: Row[]) => {
  const usLots = rows.filter(isUsLot);
  if (usLots.length === 0) {
    return rows.map((row) => ({ ...row, investedInr: Number(row.investmentAmount) }));
  }
  const earliest = Math.min(...usLots.map((lot) => lot.investmentDate.getTime()));
  const stored = await readStoredPrices([FX_KEY], subDays(new Date(earliest), FX_LOOKBACK_DAYS));
  const history = stored.get(FX_KEY) ?? [];
  const missing = usLots.some(
    (lot) =>
      parseOptionalNumber(lot.purchaseFxRate) === null &&
      getFxRateToInrFromHistory(lot.investmentDate, history, null) === null,
  );
  const fallback = missing ? await getUsdInrRate() : null;
  return rows.map((row) => {
    const amount = Number(row.investmentAmount);
    if (!isUsLot(row)) {
      return { ...row, investedInr: amount };
    }
    const rate =
      parseOptionalNumber(row.purchaseFxRate) ??
      getFxRateToInrFromHistory(row.investmentDate, history, fallback);
    if (rate === null) {
      throw new TRPCError({
        code: 'SERVICE_UNAVAILABLE',
        message: 'The USD to INR rate is unavailable. Try again in a moment',
      });
    }
    return { ...row, investedInr: roundCurrency(amount * rate) };
  });
};
