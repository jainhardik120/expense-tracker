'use client';

import { formatInTimeZone } from 'date-fns-tz';
import {
  CircleOff,
  HandCoins,
  Info,
  Plus,
  ReceiptIndianRupee,
  SquarePen,
  Trash,
} from 'lucide-react';

import { type RowMenuAction } from '@/components/data-table/row-context-menu';
import { RowMenuButton } from '@/components/data-table/row-menu-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { type ZonedFormat } from '@/hooks/use-zoned-format';
import { formatCurrency, DATE_FORMAT, formatPercent, formatNumber } from '@/lib/format';
import { toViewValue } from '@/lib/investment-selection';
import {
  FX_RATE_DECIMALS,
  getInvestmentCategory,
  investmentCategoryLabels,
  investmentKindLabels,
  isUnitBasedInvestment,
  normalizeStockMarket,
} from '@/lib/investments';
import type { ColumnDef } from '@/lib/table';
import { type RouterOutput } from '@/server/routers';
import { PERCENTAGE_DIVISOR } from '@/types';

import {
  DESKTOP_ONLY,
  NAME_CELL,
  PHONE_SHRINK,
  PhoneProfit,
  SignedCell,
  TwoLines,
  unitsLabel,
} from './investment-cells';
import {
  CreateInvestmentForm,
  DeleteInvestmentDialog,
  UpdateInvestmentForm,
} from './investment-forms';
import { InvestmentPaymentsDialog } from './investment-payments-dialog';
import { CloseInvestmentForm, type SaleTarget, SellUnitsForm } from './sale-forms';

type InvestmentRow = RouterOutput['investments']['getInvestmentsInitialData']['positions'][number];

const getBuyPrice = (row: InvestmentRow) => {
  const units = Number(row.units);
  return units > 0 ? row.investedAmountDisplay / units : null;
};

const USD_CURRENCY = 'USD';
const INR_CURRENCY = 'INR';
const CHARGES_PERCENT_DECIMALS = 3;

const CurrencyDetailsPopover = ({ row }: { row: InvestmentRow }) => {
  if (row.displayCurrency !== USD_CURRENCY) {
    return <span>-</span>;
  }

  const buyValueInr = row.investedAmountInr;
  const currentValueInr = row.currentValueInrAtCurrentFx;
  const buyFxRate = row.investedAmountFxRateToInr;
  const currentFxRate = row.currentFxRateToInr ?? row.liveFxRateToInr;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button className="h-7 px-2" size="sm" variant="outline">
          <Info className="mr-1 size-3.5" />
          FX
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 text-xs">
        <div className="grid gap-1">
          <div className="font-semibold">USD to INR Details</div>
          <div>Buy value (USD): {formatCurrency(row.investedAmountDisplay, USD_CURRENCY)}</div>
          <div>Buy value (INR @ purchase-date FX): {formatCurrency(buyValueInr, INR_CURRENCY)}</div>
          <div>
            Current value (USD):{' '}
            {row.valuationAmountDisplay === null
              ? '-'
              : formatCurrency(row.valuationAmountDisplay, USD_CURRENCY)}
          </div>
          <div>
            Current value (INR @ today FX):{' '}
            {currentValueInr === null ? '-' : formatCurrency(currentValueInr, INR_CURRENCY)}
          </div>
          <div>
            Purchase FX: {buyFxRate === null ? '-' : formatNumber(buyFxRate, FX_RATE_DECIMALS)}
          </div>
          <div>
            Today FX: {currentFxRate === null ? '-' : formatNumber(currentFxRate, FX_RATE_DECIMALS)}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

const lotName = (row: InvestmentRow) =>
  row.instrumentName ?? row.instrumentCode ?? investmentKindLabels[row.normalizedKind];

const lotUnits = (row: InvestmentRow) => unitsLabel(Number(row.units ?? 0), row.normalizedKind);

const lotDetail = (row: InvestmentRow, zoned: ZonedFormat) => {
  const units = lotUnits(row);
  return (
    <>
      <span className="md:hidden">
        {zoned(row.investmentDate, DATE_FORMAT.date)}
        {units === null ? '' : ' · '}
      </span>
      {units}
    </>
  );
};

const saleTarget = (row: InvestmentRow, zoned: ZonedFormat): SaleTarget => ({
  id: row.id,
  name: lotName(row),
  boughtOn: zoned(row.investmentDate, DATE_FORMAT.date),
  boughtAt: row.investmentDate,
  position: {
    units: Number(row.units ?? 0),
    invested: row.investedAmountDisplay,
    currentValue: row.valuationAmountDisplay,
    currency: row.displayCurrency,
    fxRateToInr: row.currentFxRateToInr ?? row.liveFxRateToInr,
  },
});

const describeLot = (row: InvestmentRow, zoned: ZonedFormat) => {
  const units = lotUnits(row);
  const amount = formatCurrency(row.investedAmountDisplay, row.displayCurrency);
  const size = units === null ? amount : `${units} for ${amount}`;
  return `${lotName(row)}, ${size}, bought ${zoned(row.investmentDate, DATE_FORMAT.date)}`;
};

type FilterOption = { label: string; value: string; count: number };

export const createInvestmentColumns = (
  zoned: ZonedFormat,
  filters: {
    categoryOptions: FilterOption[];
    instrumentOptions: FilterOption[];
    statusOptions: FilterOption[];
  },
  rowActions: (row: InvestmentRow) => RowMenuAction[],
): ColumnDef<InvestmentRow>[] => [
  {
    id: 'category',
    accessorFn: (row) => getInvestmentCategory(row.normalizedKind, row.isRsuPosition),
    header: 'Category',
    cell: ({ row }) =>
      investmentCategoryLabels[
        getInvestmentCategory(row.original.normalizedKind, row.original.isRsuPosition)
      ],
    meta: {
      label: 'Category',
      className: DESKTOP_ONLY,
      variant: 'multiSelect',
      options: filters.categoryOptions,
    },
    enableColumnFilter: true,
  },
  {
    id: 'instrument',
    accessorFn: (row) =>
      toViewValue(
        row.normalizedKind,
        row.instrumentCode?.trim() ?? '',
        row.normalizedStockMarket,
        row.isRsuPosition,
      ),
    header: 'Investment',
    enableHiding: false,
    meta: { label: 'Investment', variant: 'multiSelect', options: filters.instrumentOptions },
    enableColumnFilter: true,
  },
  {
    id: 'instrumentCode',
    accessorFn: (row) => row.instrumentName ?? row.instrumentCode ?? '-',
    header: 'Instrument',
    meta: { label: 'Instrument', className: NAME_CELL },
    cell: ({ row }) => {
      const name = row.original.instrumentName ?? row.original.instrumentCode ?? '-';
      const salaryPeriod = row.original.epfoSchedule?.salaryPeriodStart ?? null;
      const isRsuRelease = (row.original.rsuVestId ?? null) !== null;
      return (
        <div>
          <p className="truncate font-medium">{name}</p>
          <p className="text-muted-foreground truncate text-xs">{lotDetail(row.original, zoned)}</p>
          {salaryPeriod === null ? null : (
            <p className="text-muted-foreground truncate text-xs">
              {formatInTimeZone(salaryPeriod, 'UTC', DATE_FORMAT.month)} salary
            </p>
          )}
          {isRsuRelease ? (
            <p className="text-muted-foreground truncate text-xs">
              RSU release, edit from RSU vesting
            </p>
          ) : null}
          {row.original.soldFromId === null ? null : (
            <p className="text-muted-foreground truncate text-xs">Part sale</p>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'investmentDate',
    header: 'Bought',
    meta: { label: 'Bought', className: DESKTOP_ONLY },
    cell: ({ row }) => zoned(row.original.investmentDate, DATE_FORMAT.date),
  },
  {
    accessorKey: 'valuationAmount',
    header: 'Value',
    cell: ({ row }) => {
      const {
        valuationAmountDisplay,
        liveUnitPriceDisplay,
        displayCurrency,
        pnlDisplay,
        pnlPercentage,
      } = row.original;
      return (
        <>
          <p>
            {valuationAmountDisplay === null
              ? '-'
              : formatCurrency(valuationAmountDisplay, displayCurrency)}
          </p>
          {liveUnitPriceDisplay === null ? null : (
            <p className="text-muted-foreground text-xs max-md:hidden">
              at {formatCurrency(liveUnitPriceDisplay, displayCurrency)}
            </p>
          )}
          <PhoneProfit currency={displayCurrency} percentage={pnlPercentage} value={pnlDisplay} />
        </>
      );
    },
    meta: { align: 'right', label: 'Value', className: PHONE_SHRINK },
  },
  {
    accessorKey: 'pnl',
    header: 'P/L',
    cell: ({ row }) => (
      <SignedCell
        currency={row.original.displayCurrency}
        percentage={row.original.pnlPercentage}
        value={row.original.pnlDisplay}
      />
    ),
    meta: { align: 'right', label: 'P/L', className: DESKTOP_ONLY },
  },
  {
    accessorKey: 'dayChange',
    header: '1D Change',
    cell: ({ row }) => (
      <SignedCell
        currency={row.original.displayCurrency}
        percentage={row.original.dayChangePercentage}
        value={row.original.isClosedPosition ? null : row.original.dayChangeDisplay}
      />
    ),
    meta: { align: 'right', label: '1D Change', className: DESKTOP_ONLY },
  },
  {
    accessorKey: 'investmentAmount',
    header: 'Invested',
    cell: ({ row }) => {
      const buyPrice = getBuyPrice(row.original);
      return (
        <TwoLines
          detail={
            buyPrice === null
              ? null
              : `at ${formatCurrency(buyPrice, row.original.displayCurrency)}`
          }
          main={formatCurrency(row.original.investedAmountDisplay, row.original.displayCurrency)}
        />
      );
    },
    meta: { align: 'right', label: 'Invested', className: DESKTOP_ONLY },
  },
  {
    id: 'rsu',
    accessorFn: (row) => row.isRsuPosition,
    enableSorting: false,
    header: 'Tag',
    meta: { label: 'Tag', className: DESKTOP_ONLY },
    cell: ({ row }) => {
      if (row.original.isRsuPosition) {
        return <Badge variant="secondary">RSU</Badge>;
      }
      if (row.original.normalizedKind === 'epfo') {
        return <Badge variant="secondary">EPFO</Badge>;
      }
      return <span>-</span>;
    },
  },
  {
    accessorKey: 'paidAmount',
    header: 'Paid',
    cell: ({ row }) =>
      row.original.paidAmount === null ? '-' : formatCurrency(row.original.paidAmount),
    meta: { align: 'right', className: DESKTOP_ONLY, label: 'Paid' },
  },
  {
    accessorKey: 'charges',
    header: 'Charges',
    cell: ({ row }) => {
      const { charges, investedAmountInr } = row.original;
      if (charges === null) {
        return <span>-</span>;
      }
      const percentage =
        investedAmountInr === 0 ? null : (charges / investedAmountInr) * PERCENTAGE_DIVISOR;
      return (
        <span className={charges > 0 ? 'text-red-600' : 'text-muted-foreground'}>
          {formatCurrency(charges)}
          {percentage === null ? '' : ` (${formatPercent(percentage, CHARGES_PERCENT_DECIMALS)})`}
        </span>
      );
    },
    meta: { align: 'right', className: DESKTOP_ONLY, label: 'Charges' },
  },
  {
    id: 'fxDetails',
    accessorFn: (row) => row.displayCurrency,
    enableSorting: false,
    header: 'INR Details',
    meta: { label: 'INR Details', className: DESKTOP_ONLY },
    cell: ({ row }) => <CurrencyDetailsPopover row={row.original} />,
  },
  {
    id: 'status',
    accessorFn: (row) => (row.isClosedPosition ? 'closed' : 'open'),
    header: 'Status',
    meta: {
      label: 'Status',
      className: DESKTOP_ONLY,
      variant: 'multiSelect',
      options: filters.statusOptions,
    },
    enableColumnFilter: true,
    cell: ({ row }) => (
      <Badge variant={row.original.isClosedPosition ? 'secondary' : 'success'}>
        {row.original.isClosedPosition ? 'Closed' : 'Open'}
      </Badge>
    ),
  },
  {
    id: 'actions',
    header: '',
    enableHiding: false,
    meta: { className: PHONE_SHRINK },
    cell: ({ row }) => (
      <RowMenuButton actions={rowActions(row.original)} label={lotName(row.original)} />
    ),
  },
];

const investmentPaymentsTitle = (row: InvestmentRow) => `Payments · ${lotName(row)}`;

export const investmentRowActions = (
  row: InvestmentRow,
  {
    zoned,
    refresh,
    onLinkPayment,
  }: {
    zoned: ZonedFormat;
    refresh: () => void;
    onLinkPayment: (investmentId: string, title: string) => void;
  },
): RowMenuAction[] => {
  const target = saleTarget(row, zoned);
  const linkPayment = (investmentId: string) => {
    onLinkPayment(investmentId, investmentPaymentsTitle(row));
  };
  const isRsuRelease = (row.rsuVestId ?? null) !== null;
  const edit: RowMenuAction = {
    key: 'edit',
    label: 'Edit',
    icon: SquarePen,
    dialog: (dialog) => (
      <UpdateInvestmentForm
        dialog={dialog}
        initialData={row}
        investmentId={row.id}
        refresh={refresh}
      />
    ),
  };
  const close: RowMenuAction = {
    key: 'close',
    label: 'Close position',
    icon: CircleOff,
    dialog: (dialog) => (
      <CloseInvestmentForm
        dialog={dialog}
        refresh={refresh}
        target={target}
        onLinkPayment={linkPayment}
      />
    ),
  };
  const isSoldLot = row.soldFromId !== null;
  const canSellUnits =
    !row.isClosedPosition &&
    !row.isRsuPosition &&
    isUnitBasedInvestment(row.normalizedKind) &&
    Number(row.units) > 0;
  const sell: RowMenuAction = {
    key: 'sell',
    label: 'Sell units',
    icon: HandCoins,
    dialog: (dialog) => (
      <SellUnitsForm
        dialog={dialog}
        refresh={refresh}
        target={target}
        onLinkPayment={linkPayment}
      />
    ),
  };
  const remove: RowMenuAction = {
    key: 'delete',
    label: 'Delete',
    icon: Trash,
    destructive: true,
    dialog: (dialog) => (
      <DeleteInvestmentDialog
        dialog={dialog}
        investmentId={row.id}
        item={describeLot(row, zoned)}
        refresh={refresh}
      />
    ),
  };
  return [
    {
      key: 'new',
      label: 'New investment',
      icon: Plus,
      dialog: (dialog) => (
        <CreateInvestmentForm
          dialog={dialog}
          prefill={{
            investmentKind: row.normalizedKind,
            instrumentCode: row.instrumentCode ?? '',
            stockMarket: normalizeStockMarket(row.normalizedStockMarket),
            isRsu: row.isRsuPosition,
          }}
          refresh={refresh}
        />
      ),
    },
    {
      key: 'payments',
      label: 'Payments',
      icon: ReceiptIndianRupee,
      dialog: (dialog) => (
        <InvestmentPaymentsDialog
          dialog={dialog}
          investmentId={row.id}
          title={investmentPaymentsTitle(row)}
          onChanged={refresh}
        />
      ),
    },
    ...(isRsuRelease || isSoldLot ? [] : [edit]),
    ...(canSellUnits ? [sell] : []),
    ...(row.isClosedPosition ? [] : [close]),
    ...(isRsuRelease ? [] : [remove]),
  ];
};
