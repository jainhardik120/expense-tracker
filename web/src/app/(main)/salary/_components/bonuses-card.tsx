'use client';

import { useMemo } from 'react';

import { Trash2 } from 'lucide-react';

import { DataTable } from '@/components/data-table/data-table';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ZonedDate } from '@/components/zoned-date';
import { useDataTable } from '@/hooks/use-data-table';
import { formatCurrency } from '@/lib/format';
import { formatTaxRate } from '@/lib/salary';
import type { ColumnDef } from '@/lib/table';
import { api } from '@/server/react';

import { BonusDialog } from './salary-dialogs';
import { type SalaryData } from './shared';

type OneTimeIncome = SalaryData['oneTimeIncome'][number];

const createColumns = (
  deleteBonus: ReturnType<typeof api.salary.deleteBonus.useMutation>,
  refresh: () => void,
): ColumnDef<OneTimeIncome>[] => [
  {
    id: 'income',
    accessorFn: (income) => income.name,
    header: 'Income',
    cell: ({ row }) => (
      <div className="whitespace-normal">
        <p className="font-medium">{row.original.name}</p>
        <p className="text-muted-foreground text-xs">
          <ZonedDate value={row.original.date} />
          {row.original.isEstimate ? ' · estimate' : ''}
        </p>
      </div>
    ),
  },
  {
    id: 'total',
    accessorFn: (income) => income.gross,
    header: 'Total',
    cell: ({ row }) => (
      <div className="tabular-nums">
        <p className="font-medium">{formatCurrency(row.original.gross)}</p>
        <p className="text-muted-foreground text-xs">
          {formatCurrency(row.original.gross - row.original.tax)} net
        </p>
      </div>
    ),
    meta: { align: 'right' },
  },
  {
    id: 'tax',
    accessorFn: (income) => income.tax,
    header: 'Tax due',
    cell: ({ row }) => (
      <div className="tabular-nums">
        <p className="font-medium">{formatCurrency(row.original.tax)}</p>
        <p className="text-muted-foreground text-xs">
          {formatTaxRate(row.original.tax, row.original.gross)}
        </p>
      </div>
    ),
    meta: { align: 'right' },
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) =>
      row.original.source === 'rsu' ? null : (
        <div className="flex justify-end">
          <DeleteConfirmationDialog
            item={row.original.name}
            mutation={deleteBonus}
            mutationInput={{ id: row.original.id }}
            refresh={refresh}
          >
            <Button aria-label={`Delete ${row.original.name}`} size="icon" variant="ghost">
              <Trash2 />
            </Button>
          </DeleteConfirmationDialog>
        </div>
      ),
  },
];

export const BonusesCard = ({ data, refresh }: { data: SalaryData; refresh: () => void }) => {
  const deleteBonus = api.salary.deleteBonus.useMutation();
  const columns = useMemo(() => createColumns(deleteBonus, refresh), [deleteBonus, refresh]);
  const { table } = useDataTable({ data: data.oneTimeIncome, columns, pageCount: -1 });

  return (
    <Card>
      <CardHeader>
        <CardTitle>One-time bonuses and RSUs</CardTitle>
        <CardDescription>Tax due counts each one on top of your salary, by date.</CardDescription>
        <CardAction>
          <BonusDialog components={data.components} onSaved={refresh} />
        </CardAction>
      </CardHeader>
      <CardContent>
        {data.oneTimeIncome.length === 0 ? (
          <p className="text-muted-foreground text-sm">No bonuses or RSU vests this year.</p>
        ) : (
          <DataTable
            background={false}
            enablePagination={false}
            getItemValue={(income) => income.id}
            showBorder={false}
            table={table}
          />
        )}
      </CardContent>
    </Card>
  );
};
