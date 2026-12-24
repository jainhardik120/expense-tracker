'use client';

import { type ReactNode } from 'react';

import { Info } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useZonedFormat } from '@/hooks/use-zoned-format';
import { formatCurrency, formatPercent, formatSignedCurrency } from '@/lib/format';
import { heldUnderAYear } from '@/lib/investment-holding';
import { cn } from '@/lib/utils';
import { isIndianMarketOpen } from '@/server/helpers/investment/market-hours';
import { type RouterOutput } from '@/server/routers';

import { xirrText } from './investment-cells';
import { getSignedValueTone } from './signed-value-tone';
import { type TodayFigure } from './use-today-change';

type DashboardData = RouterOutput['investments']['getInvestmentsInitialData']['dashboard'];

const DAY_KEY_FORMAT = 'yyyy-MM-dd';

export const separateHoldingLabels: Record<
  DashboardData['separateHoldings'][number]['key'],
  string
> = {
  epfo: 'EPFO',
  us_stocks: 'US stocks',
};

const LiveStatus = ({ asOf, isLive }: { asOf: Date | null; isLive: boolean }) => {
  const zoned = useZonedFormat();
  const isToday = zoned(asOf, DAY_KEY_FORMAT) === zoned(new Date(), DAY_KEY_FORMAT);
  const isOpen = isLive && isToday && isIndianMarketOpen(new Date());
  const closedLabel = isLive ? 'Market closed' : 'Last saved';
  return (
    <div className="text-muted-foreground mt-1 flex min-h-4 items-center gap-1.5 text-xs font-normal">
      {asOf === null ? null : (
        <>
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              isOpen ? 'animate-pulse bg-green-600' : 'bg-muted-foreground',
            )}
          />
          {isOpen ? 'Live' : closedLabel} · as of{' '}
          {zoned(asOf, isToday ? 'h:mm a' : 'd MMM, h:mm a')}
        </>
      )}
    </div>
  );
};

const NumberRow = ({
  label,
  value,
  tone,
  inline,
}: {
  label: ReactNode;
  value: string;
  tone?: string;
  inline?: { text: string; tone: string };
}) => (
  <div className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
    <span className="text-muted-foreground text-sm">{label}</span>
    <span className="text-right whitespace-nowrap">
      {inline === undefined ? null : (
        <span className={cn('mr-2 text-xs tabular-nums', inline.tone)}>{inline.text}</span>
      )}
      <span className={cn('font-semibold tabular-nums', tone)}>{value}</span>
    </span>
  </div>
);

const TodayRow = ({ today }: { today: TodayFigure }) => {
  const parts =
    today.funds === null
      ? []
      : [
          { label: 'Stocks and others', value: today.others },
          ...(today.funds.estimate === null
            ? []
            : [{ label: 'Funds, estimated', value: today.funds.estimate }]),
          {
            label:
              today.funds.estimate === null
                ? 'Funds'
                : `Not counted: funds at their ${today.funds.navLabel} NAV`,
            value: today.funds.atNav,
          },
        ];
  return (
    <NumberRow
      label={
        parts.length === 0 ? (
          today.label
        ) : (
          <Popover>
            <PopoverTrigger className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
              {today.label}
              <Info aria-hidden className="size-3.5" />
              <span className="sr-only">Show how it is made up</span>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 space-y-2 text-sm">
              {parts.map((part) => (
                <div key={part.label} className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">{part.label}</span>
                  <span
                    className={cn('whitespace-nowrap tabular-nums', getSignedValueTone(part.value))}
                  >
                    {formatSignedCurrency(part.value)}
                  </span>
                </div>
              ))}
            </PopoverContent>
          </Popover>
        )
      }
      tone={getSignedValueTone(today.value)}
      value={formatSignedCurrency(today.value)}
    />
  );
};

export const YourNumbersCard = ({
  asOf,
  isLive,
  dashboard,
  totalCharges,
  today,
}: {
  asOf: Date | null;
  isLive: boolean;
  dashboard: DashboardData;
  totalCharges: number;
  today: TodayFigure;
}) => {
  const { summary } = dashboard;
  const separate = dashboard.separateHoldings.filter((holding) => holding.openPositions > 0);
  const everything = separate.reduce(
    (total, holding) => total + holding.valuationAmount,
    summary.valuationAmount,
  );
  return (
    <Card className="md:col-span-2 xl:col-span-1">
      <CardHeader>
        <CardTitle>Your numbers</CardTitle>
        <LiveStatus asOf={asOf} isLive={isLive} />
      </CardHeader>
      <CardContent className="divide-y">
        {separate.length === 0 ? null : (
          <NumberRow label="Everything you own" value={formatCurrency(everything)} />
        )}
        {separate.map((holding) => (
          <NumberRow
            key={holding.key}
            inline={{
              text: `1D ${formatSignedCurrency(holding.dayChange)}`,
              tone: getSignedValueTone(holding.dayChange),
            }}
            label={separateHoldingLabels[holding.key]}
            value={formatCurrency(holding.valuationAmount)}
          />
        ))}
        <NumberRow label="Portfolio value" value={formatCurrency(summary.valuationAmount)} />
        <NumberRow
          inline={
            totalCharges > 0
              ? {
                  text: `+ ${formatCurrency(totalCharges)} charges`,
                  tone: 'text-muted-foreground',
                }
              : undefined
          }
          label="Invested"
          value={formatCurrency(summary.investedAmount)}
        />
        <NumberRow
          inline={
            summary.pnlPercentage === null
              ? undefined
              : {
                  text: formatPercent(summary.pnlPercentage),
                  tone: getSignedValueTone(summary.pnl),
                }
          }
          label="Unrealised P/L"
          tone={getSignedValueTone(summary.pnl)}
          value={formatCurrency(summary.pnl)}
        />
        <TodayRow today={today} />
        <NumberRow
          label="Realised P/L"
          tone={getSignedValueTone(summary.realizedPnl)}
          value={formatCurrency(summary.realizedPnl)}
        />
        <NumberRow
          label="XIRR"
          tone={
            summary.xirr === null || heldUnderAYear(summary.firstInvestedAt)
              ? 'text-muted-foreground'
              : getSignedValueTone(summary.xirr)
          }
          value={xirrText(summary.xirr, summary.firstInvestedAt)}
        />
      </CardContent>
    </Card>
  );
};
