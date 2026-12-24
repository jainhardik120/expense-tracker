'use client';

import { isBefore } from 'date-fns';
import { Eye, SquarePen, Trash } from 'lucide-react';

import { RowActions, RowActionTrigger } from '@/components/data-table/row-actions';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import { Badge } from '@/components/ui/badge';
import { ZonedDate } from '@/components/zoned-date';
import { formatCurrency } from '@/lib/format';
import type { ColumnDef } from '@/lib/table';
import { api } from '@/server/react';
import { type RouterOutput } from '@/server/routers';

import { RecordRecurringPayment } from './record-recurring-payment';
import { RecurringPaymentDetailsDialog } from './recurring-payment-details-dialog';
import { UpdateRecurringPaymentForm } from './recurring-payment-forms';

type RecurringPayment =
  RouterOutput['recurringPayments']['getRecurringPayments']['recurringPayments'][number];

const frequencyLabels: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

const frequencyUnits: Record<string, string> = {
  daily: 'days',
  weekly: 'weeks',
  monthly: 'months',
  quarterly: 'quarters',
  yearly: 'years',
};

const isActive = (payment: RecurringPayment): boolean => {
  if (payment.endDate === null) {
    return true;
  }
  const now = new Date();
  return isBefore(now, payment.endDate);
};

export const createRecurringPaymentColumns = (
  refresh: () => void,
): ColumnDef<RecurringPayment>[] => [
  {
    accessorKey: 'name',
    header: 'Name',
  },
  {
    accessorKey: 'category',
    header: 'Category',
  },
  {
    accessorKey: 'amount',
    header: 'Amount',
    cell: ({ row }) => formatCurrency(row.original.amount),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'totalPaid',
    header: 'Total paid',
    cell: ({ row }) => (
      <span className="tabular-nums">{formatCurrency(row.original.totalPaid)}</span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorKey: 'transactionCount',
    header: 'Transactions',
    cell: ({ row }) => <span className="tabular-nums">{row.original.transactionCount}</span>,
    meta: { align: 'right' },
  },
  {
    accessorKey: 'frequency',
    header: 'Frequency',
    cell: ({ row }) => {
      const multiplier = parseFloat(row.original.frequencyMultiplier);
      const freqLabel = frequencyLabels[row.original.frequency] ?? row.original.frequency;
      if (multiplier === 1) {
        return freqLabel;
      }
      return `Every ${multiplier} ${frequencyUnits[row.original.frequency] ?? freqLabel.toLowerCase()}`;
    },
  },
  {
    accessorKey: 'startDate',
    header: 'Start Date',
    cell: ({ row }) => <ZonedDate value={row.original.startDate} />,
  },
  {
    accessorKey: 'endDate',
    header: 'End Date',
    cell: ({ row }) => <ZonedDate fallback="N/A" value={row.original.endDate} />,
  },
  {
    accessorKey: 'nextPaymentDate',
    header: 'Next Due',
    cell: ({ row }) => <ZonedDate fallback="-" value={row.original.nextPaymentDate} />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ row }) => {
      const active = isActive(row.original);
      const { missedDates } = row.original;
      const lastMissed = missedDates.at(-1);
      return (
        <div>
          <span className="flex items-center gap-2">
            <Badge variant={active ? 'success' : 'secondary'}>
              {active ? 'Active' : 'Inactive'}
            </Badge>
            {missedDates.length === 0 ? null : (
              <Badge variant="destructive">{missedDates.length} missed</Badge>
            )}
          </span>
          {lastMissed === undefined ? null : (
            <p className="text-muted-foreground mt-1 text-xs">
              {missedDates.length === 1 ? 'due ' : 'latest due '}
              <ZonedDate value={lastMissed} />
            </p>
          )}
        </div>
      );
    },
  },
  {
    id: 'actions',
    cell: ({ row }) => {
      const deleteMutation = api.recurringPayments.deleteRecurringPayment.useMutation();

      return (
        <RowActions>
          {isActive(row.original) ? <RecordRecurringPayment payment={row.original} /> : null}
          <RecurringPaymentDetailsDialog
            recurringPayment={row.original}
            trigger={<RowActionTrigger icon={Eye} label="Details" />}
          />
          <UpdateRecurringPaymentForm
            initialData={row.original}
            recurringPaymentId={row.original.id}
            refresh={refresh}
            trigger={<RowActionTrigger icon={SquarePen} label="Edit" />}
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
