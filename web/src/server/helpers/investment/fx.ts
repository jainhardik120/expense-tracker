import { TRPCError } from '@trpc/server';

import { instrumentedFunction } from '@/lib/instrumentation';
import type { InvestmentKindValue, StockMarketValue } from '@/lib/investments';
import { MS_PER_SECOND, type SaleCurrency } from '@/types';

import { fetchYahooChartQuote } from './providers/commodity-market-data';
import {
  DAY_IN_MS,
  DEFAULT_USER_AGENT,
  fetchJson,
  getFxRateToInrFromHistory,
  INR_CURRENCY,
  startOfDay,
  USD_CURRENCY,
} from './shared';
import { parseOptionalNumber } from './utils';

export const getInvestmentAmountInInr = ({
  investmentAmountRaw,
  recordedFxRateRaw,
  investmentDate,
  normalizedKind,
  normalizedStockMarket,
  usdInrRate,
  usdInrHistory,
}: {
  investmentAmountRaw: string | null | undefined;
  recordedFxRateRaw: string | null;
  investmentDate: Date;
  normalizedKind: InvestmentKindValue;
  normalizedStockMarket: StockMarketValue | null;
  usdInrRate: number | null;
  usdInrHistory: Array<{ date: Date; price: number }>;
}): {
  amountInr: number;
  amountNative: number;
  currency: 'INR' | 'USD';
  purchaseFxRateToInr: number | null;
  currentFxRateToInr: number | null;
  amountInrAtCurrentFx: number | null;
} => {
  const parsedAmount = parseOptionalNumber(investmentAmountRaw) ?? 0;
  if (normalizedKind === 'stocks' && normalizedStockMarket === 'US') {
    const purchaseFxRateToInr =
      parseOptionalNumber(recordedFxRateRaw) ??
      getFxRateToInrFromHistory(investmentDate, usdInrHistory, usdInrRate);
    const currentFxRateToInr =
      usdInrRate !== null && Number.isFinite(usdInrRate) && usdInrRate > 0 ? usdInrRate : null;
    const effectivePurchaseFx = purchaseFxRateToInr ?? currentFxRateToInr;
    return {
      amountInr: effectivePurchaseFx === null ? parsedAmount : parsedAmount * effectivePurchaseFx,
      amountNative: parsedAmount,
      currency: USD_CURRENCY,
      purchaseFxRateToInr,
      currentFxRateToInr,
      amountInrAtCurrentFx: currentFxRateToInr === null ? null : parsedAmount * currentFxRateToInr,
    };
  }
  return {
    amountInr: parsedAmount,
    amountNative: parsedAmount,
    currency: INR_CURRENCY,
    purchaseFxRateToInr: 1,
    currentFxRateToInr: 1,
    amountInrAtCurrentFx: parsedAmount,
  };
};

export const getUsdInrRate = instrumentedFunction(
  'getUsdInrRate',
  async (): Promise<number | null> => {
    const quote = await fetchYahooChartQuote('USDINR=X', 'INR');
    return quote === null || quote.unitPriceNative <= 0 ? null : quote.unitPriceNative;
  },
);

export const getUsdInrHistory = instrumentedFunction(
  'getUsdInrHistory',
  async ({
    startDate,
    endDate,
  }: {
    startDate: Date;
    endDate: Date;
  }): Promise<Array<{ date: Date; price: number }>> => {
    const periodStart = Math.floor(startOfDay(startDate).getTime() / MS_PER_SECOND);
    const periodEnd = Math.floor((startOfDay(endDate).getTime() + DAY_IN_MS) / MS_PER_SECOND);
    const payload = await fetchJson<{
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              close?: Array<number | null>;
            }>;
          };
        }>;
      };
    }>(
      `https://query1.finance.yahoo.com/v8/finance/chart/USDINR%3DX?interval=1d&period1=${periodStart}&period2=${periodEnd}`,
      {
        cache: 'no-store',
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
        },
      },
    );

    const result = payload?.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const closes = result?.indicators?.quote?.[0]?.close ?? [];
    const points: Array<{ date: Date; price: number }> = [];
    for (const [index, timestamp] of timestamps.entries()) {
      const close = closes[index];
      if (close === null || !Number.isFinite(close) || close <= 0) {
        continue;
      }
      points.push({
        date: new Date(timestamp * MS_PER_SECOND),
        price: close,
      });
    }
    return points;
  },
);

const RATE_LOOKBACK_DAYS = 10;

export const saleValueInInr = async (value: string, currency: SaleCurrency, soldAt: Date) => {
  if (currency === INR_CURRENCY) {
    return value;
  }
  const [history, rate] = await Promise.all([
    getUsdInrHistory({
      startDate: new Date(soldAt.getTime() - RATE_LOOKBACK_DAYS * DAY_IN_MS),
      endDate: soldAt,
    }),
    getUsdInrRate(),
  ]);
  const fxRate = getFxRateToInrFromHistory(soldAt, history, rate);
  if (fxRate === null) {
    throw new TRPCError({
      code: 'BAD_GATEWAY',
      message: 'The dollar rate is not available right now. Enter the value in rupees instead',
    });
  }
  return (Number(value) * fxRate).toFixed(2);
};
