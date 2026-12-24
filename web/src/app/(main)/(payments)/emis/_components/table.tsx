'use client';

import { useRouter } from 'next/navigation';

import { useQueryStates } from 'nuqs';

import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { Button } from '@/components/ui/button';
import { useDataTable } from '@/hooks/use-data-table';
import { type RouterOutput } from '@/server/routers';
import { emiParser } from '@/types';
import type { CreditCards } from '@/types/router-outputs';

import { createEmiColumns } from './emi-columns';
import { CreateEmiForm } from './emi-forms';

type EmiData = RouterOutput['emis']['getEmis'];

const Table = ({ data, creditCards }: { data: EmiData; creditCards: CreditCards }) => {
  const router = useRouter();
  const [{ finished }, setParams] = useQueryStates(emiParser, { shallow: false });
  const columns = createEmiColumns(() => {
    router.refresh();
  }, creditCards);

  const { table } = useDataTable({
    data: data.emis,
    columns,
    pageCount: data.pageCount,
    shallow: false,
    initialState: {
      columnPinning: { start: [], end: ['actions'] },
      columnVisibility: { principal: false, processingFees: false, totalPaid: false },
    },
  });

  return (
    <DataTable
      emptyText={finished ? 'No EMIs yet.' : 'No EMIs left to pay.'}
      getItemValue={(item) => item.id}
      table={table}
    >
      <DataTableToolbar table={table}>
        <Button
          aria-pressed={finished}
          size="sm"
          variant="outline"
          onClick={() => {
            void setParams({ finished: finished ? null : true, page: 1 });
          }}
        >
          {finished ? 'Hide finished' : 'Show finished'}
        </Button>
        <CreateEmiForm creditCards={creditCards} />
      </DataTableToolbar>
    </DataTable>
  );
};

export default Table;
