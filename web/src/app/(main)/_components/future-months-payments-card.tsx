'use client';

import { useMemo } from 'react';

import { endOfMonth, format, parse, startOfMonth } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import { useQueryStates } from 'nuqs';

import { DataTable } from '@/components/data-table/data-table';
import { useTimezone } from '@/components/time-zone-setter';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useDataTable } from '@/hooks/use-data-table';
import { formatCurrency, DATE_FORMAT } from '@/lib/format';
import { getFutureRecurringPayments } from '@/server/helpers/recurring-calculations';
import { dateParser } from '@/types';
import type { CardsWithOutstanding } from '@/types/router-outputs';

type FutureMonthData = {
  month: string;
  emiTotal: number;
  recurringTotal: number;
  total: number;
};

const MonthButton = ({ month, onSelect }: { month: string; onSelect: (month: string) => void }) => (
  <button
    className="underline-offset-4 hover:underline"
    type="button"
    onClick={() => {
      onSelect(month);
    }}
  >
    {format(parse(month, 'yyyy-MM', new Date()), DATE_FORMAT.month)}
  </button>
);

const createFutureMonthColumns = (onSelectMonth: (month: string) => void) => [
  {
    id: 'month',
    header: 'Month',
    cell: ({ row }: { row: { original: FutureMonthData } }) => (
      <MonthButton month={row.original.month} onSelect={onSelectMonth} />
    ),
  },
  {
    id: 'emiTotal',
    header: 'EMI',
    accessorFn: (row: FutureMonthData) => formatCurrency(row.emiTotal),
    meta: { align: 'right' as const },
  },
  {
    id: 'recurringTotal',
    header: 'Recurring',
    accessorFn: (row: FutureMonthData) => formatCurrency(row.recurringTotal),
    meta: { align: 'right' as const },
  },
  {
    id: 'total',
    header: 'Total',
    accessorFn: (row: FutureMonthData) => formatCurrency(row.total),
    meta: { align: 'right' as const },
  },
];

export const FutureMonthsPaymentsCard = ({ creditData }: { creditData: CardsWithOutstanding }) => {
  const { upcomingByMonth, recurringPayments, recurringHorizon } = creditData;
  const timezone = useTimezone();
  const [, setDateRange] = useQueryStates(dateParser, { shallow: false });

  const selectMonth = (month: string) => {
    const monthStart = parse(month, 'yyyy-MM', new Date());
    void setDateRange({
      start: fromZonedTime(startOfMonth(monthStart), timezone),
      end: fromZonedTime(endOfMonth(monthStart), timezone),
    });
  };
  const recurringPaymentsByMonth = useMemo(
    () => getFutureRecurringPayments(recurringPayments, recurringHorizon, timezone),
    [recurringPayments, recurringHorizon, timezone],
  );

  const futureMonthsData = useMemo(() => {
    const allMonths = new Set([
      ...Object.keys(upcomingByMonth),
      ...Object.keys(recurringPaymentsByMonth),
    ]);

    return Array.from(allMonths)
      .sort((a, b) => a.localeCompare(b))
      .map((month) => {
        const emiPayments = upcomingByMonth[month] ?? [];
        const recurringPaymentsList = recurringPaymentsByMonth[month] ?? [];

        const emiTotal = emiPayments.reduce((sum, p) => sum + p.myShare, 0);
        const recurringTotal = recurringPaymentsList.reduce((sum, p) => sum + p.amount, 0);

        return {
          month,
          emiTotal,
          recurringTotal,
          total: emiTotal + recurringTotal,
        };
      });
  }, [upcomingByMonth, recurringPaymentsByMonth]);

  const { table } = useDataTable({
    data: futureMonthsData,
    columns: createFutureMonthColumns(selectMonth),
    pageCount: -1,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Future Months</CardTitle>
        <CardDescription>Payments still to come, this month onwards</CardDescription>
      </CardHeader>
      <CardContent>
        {futureMonthsData.length === 0 ? (
          <p className="text-muted-foreground text-sm">No upcoming payments</p>
        ) : (
          <DataTable
            background={false}
            enablePagination={false}
            getItemValue={(r) => r.month}
            showBorder={false}
            table={table}
          />
        )}
      </CardContent>
    </Card>
  );
};
