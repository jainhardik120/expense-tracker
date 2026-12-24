import { createLoader, type SearchParams } from 'nuqs/server';

import { api } from '@/server/server';
import { emiParser } from '@/types';

import Table from './_components/table';

const loader = createLoader(emiParser);

export const metadata = { title: 'EMIs' };

export default async function Page({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const { finished, ...query } = await loader(searchParams);
  const data = await api.emis.getEmis({ ...query, completed: finished ? undefined : false });
  const creditCards = await api.accounts.getCreditCards();
  return <Table creditCards={creditCards} data={data} />;
}
