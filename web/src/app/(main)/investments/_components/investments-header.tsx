'use client';

import { Button } from '@/components/ui/button';
import { type InvestmentCategoryValue } from '@/lib/investments';

import { EpfoCard } from './epfo-card';
import { FundAnalysisLink, MarketStrip } from './market-strip';
import { NextVestLink, RsuCard } from './rsu-card';

const priceSources = [
  'Stocks: Groww for India, Yahoo Finance for US',
  'Mutual funds: Groww',
  'Commodities: Groww and Hindustan Times',
  'Indices: Groww',
  'USD/INR: Yahoo Finance',
];

export const InvestmentsHeader = ({ onOpenVesting }: { onOpenVesting: () => void }) => (
  <>
    <div className="flex flex-wrap items-center justify-end gap-2">
      <NextVestLink onOpen={onOpenVesting} />
      <FundAnalysisLink />
    </div>
    <MarketStrip />
  </>
);

export const SoldToggle = ({ shown, onToggle }: { shown: boolean; onToggle: () => void }) => (
  <Button aria-pressed={shown} size="sm" variant="outline" onClick={onToggle}>
    {shown ? 'Hide sold' : 'Show sold'}
  </Button>
);

export const CategoryCards = ({
  selected,
  refresh,
}: {
  selected: Set<InvestmentCategoryValue>;
  refresh: () => Promise<void>;
}) => (
  <>
    {selected.has('epfo') ? <EpfoCard refresh={refresh} /> : null}
    <RsuCard refresh={refresh} show={selected.has('rsu')} />
  </>
);

export const PriceSources = ({ status }: { status: string }) => (
  <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs">
    <span>Prices: {status}</span>
    {priceSources.map((source) => (
      <span key={source}>{source}</span>
    ))}
    <span>
      Crypto market data provided by{' '}
      <a
        className="underline underline-offset-2"
        href="https://www.coingecko.com/"
        rel="noreferrer"
        target="_blank"
      >
        CoinGecko
      </a>
    </span>
  </div>
);
