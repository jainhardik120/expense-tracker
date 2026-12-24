'use client';

import { useState } from 'react';

import { useRouter } from 'next/navigation';

import { Pencil, X } from 'lucide-react';
import { useQueryStates } from 'nuqs';

import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { Button } from '@/components/ui/button';
import { useDataTable } from '@/hooks/use-data-table';
import { STATEMENTS_PAGE_SIZE_KEY } from '@/lib/page-size';
import { type RouterOutput } from '@/server/routers';
import { type Account, type Friend, statementParser } from '@/types';

import { BulkImportDialog } from './bulk-import-dialog';
import { CreateSelfTransferStatementForm } from './self-transfer-statement-forms';
import { createStatementColumns } from './statement-columns';
import { CreateStatementForm } from './statement-forms';
import StatementTableActionBar from './statement-table-action-bar';
import { useStatementEdits } from './use-statement-edits';

type StatementData = RouterOutput['statements']['getStatements'];
type FacetCounts = RouterOutput['statements']['getFacetCounts'];
type LineOption = RouterOutput['budget']['getLineOptions'][number];

const Table = ({
  data,
  accountsData,
  friendsData,
  categories,
  tags,
  facetCounts,
  lineOptions,
}: {
  data: StatementData;
  accountsData: Account[];
  friendsData: Friend[];
  categories: string[];
  tags: string[];
  facetCounts: FacetCounts;
  lineOptions: LineOption[];
}) => {
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [anchorRow, setAnchorRow] = useState<number | null>(null);
  const [searchParams] = useQueryStates(statementParser);
  const router = useRouter();
  const { items, canReorder, onCellSave, onReorder } = useStatementEdits(data.statements);

  const columns = createStatementColumns({
    mode,
    canReorder,
    onCellSave,
    anchorRow,
    setAnchorRow,
    onRefreshStatements: () => {
      router.refresh();
    },
    accountsData,
    friendsData,
    categories,
    tags,
    facetCounts,
    activeFilters: { category: searchParams.category, tags: searchParams.tags },
    lineOptions,
    startingBalance:
      data.summary === null
        ? undefined
        : {
            name:
              'friend' in data.summary
                ? data.summary.friend.name
                : data.summary.account.accountName,
            amount: data.summary.finalBalance,
          },
  });
  const { table } = useDataTable({
    data: items,
    columns,
    pageCount: data.pageCount,
    persistPageSizeKey: STATEMENTS_PAGE_SIZE_KEY,
    shallow: false,
    initialState: { sorting: [{ id: 'date', desc: true }], columnVisibility: { line: false } },
    enableSortingRemoval: false,
  });

  const modeButton = (
    <Button
      className="w-fit"
      size="sm"
      variant="outline"
      onClick={() => {
        setMode(mode === 'view' ? 'edit' : 'view');
      }}
    >
      {mode === 'view' ? <Pencil className="size-4" /> : <X className="size-4" />}
      {mode === 'view' ? 'Edit in table' : 'Done editing'}
    </Button>
  );

  return (
    <DataTable
      actionBar={<StatementTableActionBar table={table} />}
      enableCellSelection={mode === 'view'}
      fill
      getItemValue={(item) => item.id}
      table={table}
      onValueChange={canReorder ? onReorder : undefined}
    >
      <DataTableToolbar table={table}>
        {modeButton}
        <BulkImportDialog
          onImportSuccess={() => {
            router.refresh();
          }}
        />
        <CreateSelfTransferStatementForm accountsData={accountsData} />
        <CreateStatementForm
          accountsData={accountsData}
          categories={categories}
          friendsData={friendsData}
        />
      </DataTableToolbar>
    </DataTable>
  );
};

export default Table;
