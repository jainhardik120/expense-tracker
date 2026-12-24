'use client';

import { Info, Plus, SquarePen } from 'lucide-react';

import { type RowMenuAction } from '@/components/data-table/row-context-menu';
import { RowMenuButton } from '@/components/data-table/row-menu-button';
import { type DialogControl } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatCurrency, formatNumber } from '@/lib/format';
import { toViewValue } from '@/lib/investment-selection';
import {
  assetClassLabels,
  canTagAssetClass,
  getAssetClass,
  getInvestmentCategory,
  investmentCategoryLabels,
  investmentCategoryValues,
  FX_RATE_DECIMALS,
  normalizeStockMarket,
} from '@/lib/investments';
import type { ColumnDef } from '@/lib/table';
import { type RouterOutput } from '@/server/routers';

import {
  DESKTOP_ONLY,
  NAME_CELL,
  PHONE_SHRINK,
  PhoneProfit,
  SignedCell,
  TwoLines,
  unitsLabel,
  XirrCell,
} from './investment-cells';
import { AssetClassForm, CreateInvestmentForm } from './investment-forms';

type GroupedInvestmentRow =
  RouterOutput['investments']['getInvestmentsInitialData']['dashboard']['instrumentBreakdown'][number];

type FilterOption = { label: string; value: string; count: number };

const USD_CURRENCY = 'USD';
const INR_CURRENCY = 'INR';

const GroupedFxPopover = ({ row }: { row: GroupedInvestmentRow }) => {
  if (row.displayCurrency !== USD_CURRENCY) {
    return <span>-</span>;
  }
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
          <div>Buy value (USD): {formatCurrency(row.investedAmount, USD_CURRENCY)}</div>
          <div>
            Buy value (INR @ purchase-date FX):{' '}
            {row.buyValueInrAtPurchaseFx === null
              ? '-'
              : formatCurrency(row.buyValueInrAtPurchaseFx, INR_CURRENCY)}
          </div>
          <div>Current value (USD): {formatCurrency(row.valuationAmount, USD_CURRENCY)}</div>
          <div>
            Current value (INR @ today FX):{' '}
            {row.currentValueInrAtCurrentFx === null
              ? '-'
              : formatCurrency(row.currentValueInrAtCurrentFx, INR_CURRENCY)}
          </div>
          <div>
            Purchase FX:{' '}
            {row.buyFxRateToInr === null ? '-' : formatNumber(row.buyFxRateToInr, FX_RATE_DECIMALS)}
          </div>
          <div>
            Today FX:{' '}
            {row.currentFxRateToInr === null
              ? '-'
              : formatNumber(row.currentFxRateToInr, FX_RATE_DECIMALS)}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export const createGroupedColumns = ({
  instrumentOptions,
  statusOptions,
  isSoldView,
  refresh,
}: {
  instrumentOptions: FilterOption[];
  statusOptions: FilterOption[];
  isSoldView: boolean;
  refresh: () => Promise<void>;
}): ColumnDef<GroupedInvestmentRow>[] => [
  {
    accessorKey: 'name',
    header: 'Instrument',
    meta: { label: 'Instrument', className: NAME_CELL },
    enableHiding: false,
    cell: ({ row }) => (
      <TwoLines
        detail={[
          investmentCategoryLabels[getInvestmentCategory(row.original.kind, row.original.isRsu)],
          unitsLabel(row.original.units, row.original.kind),
        ]
          .filter(Boolean)
          .join(' · ')}
        main={<span className="font-medium">{row.original.name}</span>}
      />
    ),
  },
  {
    accessorKey: 'valuationAmount',
    header: isSoldView ? 'Sold for' : 'Value',
    cell: ({ row }) => {
      const { valuationAmount, currentUnitPrice, displayCurrency, pnl, pnlPercentage } =
        row.original;
      return (
        <>
          <p>{formatCurrency(valuationAmount, displayCurrency)}</p>
          {currentUnitPrice === null || row.original.units <= 0 ? null : (
            <p className="text-muted-foreground text-xs max-md:hidden">
              at {formatCurrency(currentUnitPrice, displayCurrency)}
            </p>
          )}
          <PhoneProfit currency={displayCurrency} percentage={pnlPercentage} value={pnl} />
        </>
      );
    },
    meta: { align: 'right', label: 'Value', className: PHONE_SHRINK },
  },
  {
    accessorKey: 'pnl',
    header: isSoldView ? 'Earned' : 'P/L',
    cell: ({ row }) => (
      <SignedCell
        currency={row.original.displayCurrency}
        percentage={row.original.pnlPercentage}
        value={row.original.pnl}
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
        value={isSoldView || row.original.openPositions === 0 ? null : row.original.dayChange}
      />
    ),
    meta: { align: 'right', label: '1D Change', className: DESKTOP_ONLY },
  },
  {
    accessorKey: 'investedAmount',
    header: 'Invested',
    cell: ({ row }) => (
      <TwoLines
        detail={
          row.original.averageBuyPrice === null
            ? null
            : `avg ${formatCurrency(row.original.averageBuyPrice, row.original.displayCurrency)}`
        }
        main={formatCurrency(row.original.investedAmount, row.original.displayCurrency)}
      />
    ),
    meta: { align: 'right', label: 'Invested', className: DESKTOP_ONLY },
  },
  {
    accessorKey: 'xirr',
    header: 'XIRR',
    cell: ({ row }) => (
      <XirrCell firstInvestedAt={row.original.firstInvestedAt} xirr={row.original.xirr} />
    ),
    meta: { align: 'right', label: 'XIRR', className: DESKTOP_ONLY },
  },
  {
    id: 'category',
    accessorFn: (row) => getInvestmentCategory(row.kind, row.isRsu),
    header: 'Category',
    cell: ({ row }) =>
      investmentCategoryLabels[getInvestmentCategory(row.original.kind, row.original.isRsu)],
    filterFn: (row, _columnId, filterValue: unknown) => {
      if (!Array.isArray(filterValue) || filterValue.length === 0) {
        return true;
      }
      return filterValue.includes(getInvestmentCategory(row.original.kind, row.original.isRsu));
    },
    meta: {
      label: 'Category',
      className: DESKTOP_ONLY,
      variant: 'multiSelect',
      options: investmentCategoryValues.map((category) => ({
        label: investmentCategoryLabels[category],
        value: category,
      })),
    },
    enableColumnFilter: true,
  },
  {
    id: 'assetClass',
    accessorFn: (row) => assetClassLabels[getAssetClass(row.kind, row.code, row.assetClass)],
    header: 'Asset class',
    meta: { className: DESKTOP_ONLY, label: 'Asset class' },
  },
  {
    id: 'positionCounts',
    accessorFn: (row) => row.openPositions,
    header: 'Open / Closed',
    meta: { className: DESKTOP_ONLY, label: 'Open / Closed' },
    cell: ({ row }) => `${row.original.openPositions} / ${row.original.closedPositions}`,
  },
  {
    id: 'fxDetails',
    accessorFn: (row) => row.displayCurrency,
    enableSorting: false,
    header: 'INR Details',
    meta: { label: 'INR Details', className: DESKTOP_ONLY },
    cell: ({ row }) => <GroupedFxPopover row={row.original} />,
  },
  {
    id: 'instrument',
    accessorFn: (row) => toViewValue(row.kind, row.code, row.stockMarket, row.isRsu),
    enableHiding: false,
    header: 'Investment',
    filterFn: (row, _columnId, filterValue: unknown) =>
      !Array.isArray(filterValue) ||
      filterValue.length === 0 ||
      filterValue.includes(
        toViewValue(
          row.original.kind,
          row.original.code,
          row.original.stockMarket,
          row.original.isRsu,
        ),
      ),
    meta: { label: 'Investment', variant: 'multiSelect', options: instrumentOptions },
    enableColumnFilter: true,
  },
  {
    id: 'status',
    accessorFn: (row) => (row.openPositions > 0 ? 'open' : 'closed'),
    enableHiding: false,
    header: 'Status',
    filterFn: () => true,
    meta: { label: 'Status', variant: 'multiSelect', options: statusOptions },
    enableColumnFilter: true,
  },
  {
    id: 'actions',
    header: '',
    enableHiding: false,
    meta: { className: PHONE_SHRINK },
    cell: ({ row }) => (
      <RowMenuButton actions={groupedRowActions(row.original, refresh)} label={row.original.name} />
    ),
  },
];

export const groupedRowActions = (
  row: GroupedInvestmentRow,
  refresh: () => Promise<void>,
): RowMenuAction[] => [
  {
    key: 'new',
    label: 'New investment',
    icon: Plus,
    dialog: (dialog) => (
      <CreateInvestmentForm
        dialog={dialog}
        prefill={{
          investmentKind: row.kind,
          instrumentCode: row.code,
          stockMarket: normalizeStockMarket(row.stockMarket),
          isRsu: row.isRsu,
        }}
        refresh={refresh}
      />
    ),
  },
  ...(canTagAssetClass(row.kind) && !row.isRsu
    ? [
        {
          key: 'asset-class',
          label: 'Edit asset class',
          icon: SquarePen,
          dialog: (dialog: DialogControl) => (
            <AssetClassForm
              assetClass={row.assetClass}
              code={row.code}
              dialog={dialog}
              kind={row.kind}
              name={row.name}
              refresh={refresh}
            />
          ),
        },
      ]
    : []),
];
