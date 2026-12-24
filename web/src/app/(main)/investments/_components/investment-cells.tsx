import { type ReactNode } from 'react';

import { formatPercent, formatSignedCurrency } from '@/lib/format';
import { daysHeld, heldUnderAYear } from '@/lib/investment-holding';
import { type InvestmentKindValue } from '@/lib/investments';
import { cn } from '@/lib/utils';

import { getSignedValueTone } from './signed-value-tone';

const UNITS_DECIMALS = 4;

export const DESKTOP_ONLY = 'max-md:hidden';
export const PHONE_SHRINK = 'max-md:w-auto!';
export const NAME_CELL = 'max-md:w-full! max-md:max-w-0';

const formatUnits = (units: number) =>
  units.toLocaleString('en-IN', { maximumFractionDigits: UNITS_DECIMALS });

export const unitsLabel = (units: number, kind: InvestmentKindValue) => {
  if (units <= 0) {
    return null;
  }
  if (kind === 'commodities') {
    return `${formatUnits(units)} g`;
  }
  return `${formatUnits(units)} ${units === 1 ? 'unit' : 'units'}`;
};

export const TwoLines = ({
  main,
  detail,
  tone,
  className,
}: {
  main: ReactNode;
  detail?: ReactNode;
  tone?: string;
  className?: string;
}) => (
  <div className={cn(tone, className)}>
    <p className="truncate">{main}</p>
    {detail === undefined || detail === null || detail === '' ? null : (
      <p className={cn('truncate text-xs', tone ?? 'text-muted-foreground')}>{detail}</p>
    )}
  </div>
);

export const SignedCell = ({
  value,
  percentage,
  currency,
}: {
  value: number | null;
  percentage: number | null;
  currency: string;
}) =>
  value === null ? (
    <span>-</span>
  ) : (
    <TwoLines
      detail={percentage === null ? null : formatPercent(percentage)}
      main={formatSignedCurrency(value, currency)}
      tone={getSignedValueTone(value)}
    />
  );

export const PhoneProfit = ({
  value,
  percentage,
  currency,
}: {
  value: number | null;
  percentage: number | null;
  currency: string;
}) =>
  value === null ? null : (
    <p className={cn('text-xs md:hidden', getSignedValueTone(value))}>
      {formatSignedCurrency(value, currency)}
      {percentage === null ? '' : ` (${formatPercent(percentage)})`}
    </p>
  );

export const xirrText = (xirr: number | null, firstInvestedAt: Date | null) => {
  if (heldUnderAYear(firstInvestedAt)) {
    const days = daysHeld(firstInvestedAt) ?? 0;
    return `held ${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return xirr === null ? '-' : formatPercent(xirr);
};

export const XirrCell = ({
  xirr,
  firstInvestedAt,
}: {
  xirr: number | null;
  firstInvestedAt: Date | null;
}) => (
  <span
    className={
      xirr === null || heldUnderAYear(firstInvestedAt)
        ? 'text-muted-foreground'
        : getSignedValueTone(xirr)
    }
    title={
      heldUnderAYear(firstInvestedAt)
        ? 'A yearly rate is misleading for less than a year. See P/L for the return so far.'
        : undefined
    }
  >
    {xirrText(xirr, firstInvestedAt)}
  </span>
);
