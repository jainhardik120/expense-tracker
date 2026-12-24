import { createLoader, type SearchParams } from 'nuqs/server';

import { api } from '@/server/server';
import { recurringPaymentParser } from '@/types';

import Table from './_components/table';

const loader = createLoader(recurringPaymentParser);

export const metadata = { title: 'Recurring payments' };

export default async function RecurringPaymentsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const pageParams = await loader(searchParams);
  const data = await api.recurringPayments.getRecurringPayments({
    ...pageParams,
  });
  return <Table data={data} />;
}
