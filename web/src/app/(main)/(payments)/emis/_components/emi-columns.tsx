'use client';

import { useState } from 'react';

import { CalendarRange, Info, SquarePen, SquareSlash, Trash } from 'lucide-react';

import { AssignedBudgetYear, BudgetYearDialog } from '@/components/budget-year-dialog';
import { RowActions, RowActionTrigger } from '@/components/data-table/row-actions';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import Modal from '@/components/modal';
import { Badge } from '@/components/ui/badge';
import { ZonedDate } from '@/components/zoned-date';
import { formatCurrency } from '@/lib/format';
import type { ColumnDef } from '@/lib/table';
import { api } from '@/server/react';
import { type RouterOutput } from '@/server/routers';
import type { CreditCard } from '@/types/router-outputs';

import EmiDetails from './emi-details';
import { UpdateEmiForm } from './emi-forms';
import { EmiSplitsDialog } from './emi-splits';
import { RecordEmiPayment } from './record-emi-payment';

type Emi = RouterOutput['emis']['getEmis']['emis'][number];

const EmiDetailsDialog = ({ emi, trigger }: { emi: Emi; trigger: React.ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <Modal
      className="min-w-106.25 sm:max-w-fit"
      open={open}
      setOpen={setOpen}
      title={emi.name}
      trigger={trigger}
    >
      <EmiDetails emi={emi} />
    </Modal>
  );
};

export const createEmiColumns = (
  refresh: () => void,
  creditCards: CreditCard[],
): ColumnDef<Emi>[] => [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <div>
        {row.original.name}
        {row.original.additionalAttributes.budgetYearId === undefined ? null : (
          <AssignedBudgetYear budgetYearId={row.original.additionalAttributes.budgetYearId} />
        )}
      </div>
    ),
  },
  {
    accessorKey: 'nextPaymentOn',
    header: 'Next Date',
    cell: ({ row }) => {
      const { nextPaymentOn } = row.original;
      if (nextPaymentOn === null) {
        return <span className="text-muted-foreground">Finished</span>;
      }
      return (
        <span className="flex items-center gap-2">
          <ZonedDate value={nextPaymentOn} />
          {nextPaymentOn < new Date() ? <Badge variant="destructive">Overdue</Badge> : null}
        </span>
      );
    },
  },
  {
    accessorKey: 'nextPaymentAmount',
    header: 'Next Payment',
    cell: ({ row }) =>
      row.original.nextPaymentAmount === null ? '' : formatCurrency(row.original.nextPaymentAmount),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'creditCardName',
    header: 'Credit Card',
  },
  {
    accessorKey: 'principal',
    header: 'Principal',
    cell: ({ row }) => formatCurrency(row.original.principal),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'processingFees',
    header: 'Processing Fees',
    cell: ({ row }) => formatCurrency(row.original.processingFees),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'monthlyEmi',
    header: 'Monthly EMI',
    cell: ({ row }) => formatCurrency(row.original.monthlyEmi),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'tenure',
    header: 'Tenure',
    meta: { align: 'right' },
  },
  {
    accessorKey: 'maxInstallmentNo',
    header: 'Paid Upto',
    meta: { align: 'right' },
  },
  {
    accessorKey: 'outstandingBalance',
    header: 'Outstanding Balance',
    cell: ({ row }) => formatCurrency(row.original.outstandingBalance),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'totalPaid',
    header: 'Total Paid',
    cell: ({ row }) => formatCurrency(row.original.totalPaid ?? '0'),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'amountLeftToBePaid',
    header: 'Amount Left',
    cell: ({ row }) => formatCurrency(row.original.amountLeftToBePaid),
    meta: { align: 'right' },
  },
  {
    id: 'actions',
    cell: ({ row }) => {
      const deleteMutation = api.emis.deleteEmi.useMutation();

      return (
        <RowActions>
          <RecordEmiPayment creditCards={creditCards} emi={row.original} />
          <UpdateEmiForm
            creditCards={creditCards}
            emiId={row.original.id}
            initialData={row.original}
            refresh={refresh}
            trigger={<RowActionTrigger icon={SquarePen} label="Edit" />}
          />
          <EmiDetailsDialog
            emi={row.original}
            trigger={<RowActionTrigger icon={Info} label="Details" />}
          />
          <EmiSplitsDialog
            emiData={row.original}
            emiId={row.original.id}
            trigger={<RowActionTrigger icon={SquareSlash} label="Splits" />}
          />
          <BudgetYearDialog
            budgetYearId={row.original.additionalAttributes.budgetYearId ?? null}
            id={row.original.id}
            kind="emi"
            name={row.original.name}
            trigger={<RowActionTrigger icon={CalendarRange} label="Budget year" />}
            onSaved={refresh}
          />
          <DeleteConfirmationDialog
            item={row.original.name}
            mutation={deleteMutation}
            mutationInput={{ id: row.original.id }}
            refresh={() => {
              refresh();
            }}
          >
            <RowActionTrigger destructive icon={Trash} label="Delete" />
          </DeleteConfirmationDialog>
        </RowActions>
      );
    },
  },
];
