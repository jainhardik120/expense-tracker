'use client';

import { useCallback, useMemo, useState } from 'react';

import { useRouter } from 'next/navigation';

import { useQueryStates } from 'nuqs';

import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { useDataTable } from '@/hooks/use-data-table';
import { useZonedFormat } from '@/hooks/use-zoned-format';
import { toSoldHolding } from '@/lib/investment-holding';
import {
  lastStockPriceTime,
  matchesSelection,
  matchesStatus,
  toViewValue,
} from '@/lib/investment-selection';
import {
  investmentCategoryLabels,
  investmentCategoryValues,
  type InvestmentCategoryValue,
  type TimelineFilters,
} from '@/lib/investments';
import { api } from '@/server/react';
import { type RouterOutput } from '@/server/routers';
import { investmentParser, MS_PER_MINUTE } from '@/types';

import { createGroupedColumns, groupedRowActions } from './grouped-columns';
import { createInvestmentColumns, investmentRowActions } from './investment-columns';
import { CreateInvestmentForm } from './investment-forms';
import { InvestmentPaymentsDialog } from './investment-payments-dialog';
import { CategoryCards, InvestmentsHeader, PriceSources, SoldToggle } from './investments-header';
import { InvestmentsOverview } from './investments-overview';

type InvestmentsPageData = RouterOutput['investments']['getInvestmentsInitialData'];

const selectionParsers = {
  category: investmentParser.category,
  instrument: investmentParser.instrument,
  status: investmentParser.status,
  page: investmentParser.page,
  perPage: investmentParser.perPage,
};

const CLOSED = 'closed';

const getTotalCharges = (positions: InvestmentsPageData['positions']) =>
  positions.reduce(
    (total, position) =>
      position.isExcludedFromPortfolioPosition ? total : total + (position.charges ?? 0),
    0,
  );

const getPriceStatus = (isError: boolean, isLive: boolean) => {
  if (isError) {
    return 'live prices unavailable, showing last saved';
  }
  return isLive ? 'live' : 'updating…';
};

const Table = ({ data, filters }: { data: InvestmentsPageData; filters: TimelineFilters }) => {
  const router = useRouter();
  const utils = api.useUtils();
  const liveQuery = api.investments.getInvestmentsLive.useQuery(
    { start: filters.start, end: filters.end, investmentKind: filters.investmentKind },
    { refetchInterval: MS_PER_MINUTE },
  );
  const { positions, dashboard } = liveQuery.data ?? data;
  const isLive = liveQuery.data !== undefined;
  const asOf = useMemo(() => lastStockPriceTime(positions), [positions]);
  const totalCharges = useMemo(() => getTotalCharges(positions), [positions]);
  const refresh = useCallback(async () => {
    await utils.investments.invalidate();
    router.refresh();
  }, [router, utils]);
  const zoned = useZonedFormat();
  const [selection, setSelection] = useQueryStates(selectionParsers);
  const instrumentOptions = useMemo(
    () =>
      dashboard.instrumentBreakdown.map((row) => ({
        label: row.name,
        value: toViewValue(row.kind, row.code, row.stockMarket, row.isRsu),
        count: row.positionsCount,
      })),
    [dashboard.instrumentBreakdown],
  );
  const categoryOptions = useMemo(
    () =>
      dashboard.categoryBreakdown.map((row) => ({
        label: investmentCategoryLabels[row.category],
        value: row.category,
        count: row.totalPositions,
      })),
    [dashboard.categoryBreakdown],
  );
  const statusOptions = useMemo(() => {
    const closed = positions.filter((position) => position.isClosedPosition).length;
    return [
      { label: 'Open', value: 'open', count: positions.length - closed },
      { label: 'Closed', value: 'closed', count: closed },
    ];
  }, [positions]);
  const [payments, setPayments] = useState<{ id: string; title: string } | null>(null);
  const rowActions = useCallback(
    (row: InvestmentsPageData['positions'][number]) =>
      investmentRowActions(row, {
        zoned,
        refresh: () => {
          void refresh();
        },
        onLinkPayment: (id, title) => {
          setPayments({ id, title });
        },
      }),
    [zoned, refresh],
  );
  const columns = useMemo(
    () =>
      createInvestmentColumns(
        zoned,
        { categoryOptions, instrumentOptions, statusOptions },
        rowActions,
      ),
    [zoned, categoryOptions, instrumentOptions, statusOptions, rowActions],
  );
  const isSoldView = selection.status.length === 1 && selection.status[0] === CLOSED;
  const showsSold = selection.status.includes(CLOSED);
  const groupedColumns = useMemo(
    () => createGroupedColumns({ instrumentOptions, statusOptions, isSoldView, refresh }),
    [instrumentOptions, statusOptions, isSoldView, refresh],
  );
  const matchingPositions = useMemo(
    () =>
      positions.filter(
        (position) =>
          matchesSelection(position, selection) &&
          matchesStatus(
            { hasOpen: !position.isClosedPosition, hasClosed: position.isClosedPosition },
            selection,
          ),
      ),
    [positions, selection],
  );
  const visibleInstruments = useMemo(() => {
    const visible = dashboard.instrumentBreakdown.filter((row) =>
      matchesStatus(
        { hasOpen: row.openPositions > 0, hasClosed: row.closedPositions > 0 },
        selection,
      ),
    );
    return isSoldView ? visible.map((row) => toSoldHolding(row, positions)) : visible;
  }, [dashboard.instrumentBreakdown, selection, isSoldView, positions]);
  const pageStart = Math.max(selection.page - 1, 0) * selection.perPage;
  const pagePositions = useMemo(
    () => matchingPositions.slice(pageStart, pageStart + selection.perPage),
    [matchingPositions, pageStart, selection.perPage],
  );

  const { table } = useDataTable({
    data: pagePositions,
    columns,
    pageCount: Math.max(1, Math.ceil(matchingPositions.length / selection.perPage)),
    initialState: {
      columnVisibility: {
        category: false,
        instrument: false,
        paidAmount: false,
        charges: false,
        rsu: false,
        fxDetails: false,
      },
    },
    persistColumnsKey: 'investments',
  });
  const { table: groupedTable } = useDataTable({
    data: visibleInstruments,
    columns: groupedColumns,
    pageCount: 1,
    manualFiltering: false,
    initialState: {
      columnVisibility: {
        category: false,
        instrument: false,
        assetClass: false,
        positionCounts: false,
        status: false,
        fxDetails: false,
      },
    },
    persistColumnsKey: 'investment-holdings',
  });
  const selectedCategories = new Set<InvestmentCategoryValue>(
    selection.category.filter((category): category is InvestmentCategoryValue =>
      investmentCategoryValues.includes(category as InvestmentCategoryValue),
    ),
  );
  const select = (next: { category?: string[]; instrument?: string[] }) => {
    void setSelection({
      category: next.category ?? selection.category,
      instrument: next.instrument ?? selection.instrument,
      page: null,
    });
  };
  const toggleCategory = (category: InvestmentCategoryValue) => {
    const nextCategories = new Set(selectedCategories);
    if (nextCategories.has(category)) {
      nextCategories.delete(category);
    } else {
      nextCategories.add(category);
    }
    select({ category: [...nextCategories], instrument: [] });
  };

  return (
    <div className="grid grid-cols-1 gap-4">
      <InvestmentsHeader
        onOpenVesting={() => {
          select({ category: ['rsu'], instrument: [] });
        }}
      />
      <InvestmentsOverview
        asOf={asOf}
        dashboard={dashboard}
        filters={filters}
        isLive={isLive}
        selectedCategories={selectedCategories}
        selection={selection}
        totalCharges={totalCharges}
        onCategoryToggle={toggleCategory}
        onSelect={select}
      />
      <CategoryCards refresh={refresh} selected={selectedCategories} />
      <PriceSources status={getPriceStatus(liveQuery.isError, isLive)} />
      <DataTable
        enablePagination={false}
        getItemValue={(item) =>
          `${item.kind}:${item.stockMarket ?? 'NA'}:${item.code}:${item.isRsu ? 'RSU' : 'REG'}`
        }
        rowMenu={(row) => groupedRowActions(row, refresh)}
        table={groupedTable}
        onRowClick={(row) => {
          const value = toViewValue(row.kind, row.code, row.stockMarket, row.isRsu);
          const alreadyOnly =
            selection.instrument.length === 1 && selection.instrument[0] === value;
          select({ instrument: alreadyOnly ? [] : [value] });
        }}
      >
        <DataTableToolbar table={groupedTable} />
      </DataTable>
      <DataTable getItemValue={(item) => item.id} rowMenu={rowActions} table={table}>
        <DataTableToolbar table={table}>
          <SoldToggle
            shown={showsSold}
            onToggle={() => {
              void setSelection({ status: showsSold ? null : ['open', CLOSED], page: null });
            }}
          />
          <CreateInvestmentForm refresh={refresh} />
        </DataTableToolbar>
      </DataTable>
      {payments === null ? null : (
        <InvestmentPaymentsDialog
          dialog={{
            open: true,
            onOpenChange: (open) => {
              if (!open) {
                setPayments(null);
              }
            },
          }}
          investmentId={payments.id}
          title={payments.title}
          onChanged={() => {
            void refresh();
          }}
        />
      )}
    </div>
  );
};

export default Table;
