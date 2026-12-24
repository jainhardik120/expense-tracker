import type {
  AssetClassTagValue,
  AssetClassValue,
  InvestmentCategoryValue,
  InvestmentKindValue,
  StockMarketValue,
} from '@/lib/investments';

import type { InvestmentRow, PriceHistoryPoint, Quote } from './types';
import type { SeparateHoldingKey } from './utils';

type DisplayCurrencyValue = 'INR' | 'USD';

type InvestmentTimelinePoint = {
  date: Date;
  investedAmount: number;
  valuationAmount: number;
  pnl: number;
};

export type DashboardInstrumentOption = {
  kind: InvestmentKindValue;
  code: string;
  stockMarket: StockMarketValue | null;
  name: string;
  displayCurrency: DisplayCurrencyValue;
  isRsu: boolean;
  isExcludedFromPortfolio: boolean;
  positionsCount: number;
  units: number;
  investedAmount: number;
  valuationAmount: number;
  pnl: number;
  dayChange: number;
  dayChangePercentage: number | null;
};

export type DashboardInstrumentBreakdown = DashboardInstrumentOption & {
  assetClass: AssetClassTagValue | null;
  openPositions: number;
  closedPositions: number;
  totalPositions: number;
  averageBuyPrice: number | null;
  currentUnitPrice: number | null;
  pnlPercentage: number | null;
  xirr: number | null;
  firstInvestedAt: Date | null;
  realizedPnl: number;
  investedAmountInr: number;
  valuationAmountInr: number;
  dayChangeInr: number;
  buyValueInrAtPurchaseFx: number | null;
  currentValueInrAtCurrentFx: number | null;
  buyFxRateToInr: number | null;
  currentFxRateToInr: number | null;
};

export type AssetAllocationEntry = {
  instrumentKey: string;
  kind: InvestmentKindValue;
  assetClass: AssetClassValue;
  investedAmount: number;
  valuationAmount: number;
  dayChange: number;
};

export type InvestmentsSummaryView = {
  summary: {
    investedAmount: number;
    valuationAmount: number;
    pnl: number;
    pnlPercentage: number | null;
    realizedPnl: number;
    dayChange: number;
    dayChangePercentage: number | null;
    xirr: number | null;
    firstInvestedAt: Date | null;
    openPositions: number;
    closedPositions: number;
    totalPositions: number;
  };
  kindBreakdown: Array<{
    kind: InvestmentKindValue;
    investedAmount: number;
    valuationAmount: number;
    pnl: number;
    pnlPercentage: number | null;
    realizedPnl: number;
    dayChange: number;
    dayChangePercentage: number | null;
    xirr: number | null;
    firstInvestedAt: Date | null;
    openPositions: number;
    closedPositions: number;
    totalPositions: number;
  }>;
  categoryBreakdown: Array<{
    category: InvestmentCategoryValue;
    investedAmount: number;
    valuationAmount: number;
    pnl: number;
    pnlPercentage: number | null;
    realizedPnl: number;
    dayChange: number;
    dayChangePercentage: number | null;
    xirr: number | null;
    firstInvestedAt: Date | null;
    openPositions: number;
    closedPositions: number;
    totalPositions: number;
  }>;
  separateHoldings: Array<{
    key: SeparateHoldingKey;
    investedAmount: number;
    valuationAmount: number;
    pnl: number;
    pnlPercentage: number | null;
    realizedPnl: number;
    dayChange: number;
    dayChangePercentage: number | null;
    xirr: number | null;
    firstInvestedAt: Date | null;
    openPositions: number;
    closedPositions: number;
    totalPositions: number;
  }>;
  assetAllocation: AssetAllocationEntry[];
  instrumentOptions: DashboardInstrumentOption[];
  instrumentBreakdown: DashboardInstrumentBreakdown[];
};

export type InvestmentsDashboard = InvestmentsSummaryView & {
  timeline: InvestmentTimelinePoint[];
};

export type InstrumentHoldingTimelinePoint = {
  date: Date;
  unitPrice: number;
  unitsHeld: number;
  holdingValue: number;
};

export type InstrumentHoldingTimeline = {
  points: Array<InstrumentHoldingTimelinePoint & { investedAmount: number }>;
  summary: {
    unitsHeld: number;
    investedAmount: number;
    latestHoldingValue: number;
    pnl: number;
  };
};

export type InstrumentTimelineEntry = {
  kind: InvestmentKindValue;
  code: string;
  stockMarket: StockMarketValue | null;
  timeline: InstrumentHoldingTimeline;
};

export type InvestmentMarketDataContext = {
  usdInrRate: number | null;
  usdInrHistory: PriceHistoryPoint[];
  quoteByInstrumentKey: Map<string, Quote>;
  nameByInstrumentKey: Map<string, string>;
  historyByInstrumentKey: Map<string, PriceHistoryPoint[]>;
};

export type EnrichedInvestment = InvestmentRow & {
  normalizedKind: InvestmentKindValue;
  normalizedStockMarket: StockMarketValue | null;
  displayCurrency: DisplayCurrencyValue;
  isRsuPosition: boolean;
  isExcludedFromPortfolioPosition: boolean;
  investedAmountInr: number;
  investedAmountNative: number;
  investedAmountCurrency: string;
  investedAmountFxRateToInr: number | null;
  currentFxRateToInr: number | null;
  investedAmountInrAtCurrentFx: number | null;
  investedAmountDisplay: number;
  instrumentName: string | null;
  isClosedPosition: boolean;
  liveUnitPrice: number | null;
  liveUnitPriceNative: number | null;
  liveUnitPriceCurrency: string | null;
  liveFxRateToInr: number | null;
  liveUnitPriceDisplay: number | null;
  valuationAmount: number | null;
  valuationAmountDisplay: number | null;
  currentValueInrAtCurrentFx: number | null;
  pnl: number | null;
  pnlDisplay: number | null;
  pnlPercentage: number | null;
  dayChange: number | null;
  dayChangeDisplay: number | null;
  dayChangePercentage: number | null;
  valuationSource: string | null;
  valuationDate: Date | null;
};
