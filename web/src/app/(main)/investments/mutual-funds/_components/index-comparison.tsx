import { GainLossChart } from '@/components/gain-loss-chart';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

import { percent, rupees } from './format';
import { type Analysis, signedRupees, toneFor } from './today';

type Benchmark = NonNullable<Analysis['benchmark']>;

const NUMBER_CELL = 'text-right tabular-nums';
const XIRR_DECIMALS = 2;

const xirrLabel = (value: number | null) => (value === null ? '—' : percent(value, XIRR_DECIMALS));

const verdictFor = (difference: number) => {
  if (Math.round(difference) === 0) {
    return 'level with';
  }
  return difference > 0 ? 'ahead of' : 'behind';
};

const ComparisonRow = ({
  label,
  value,
  indexValue,
  xirr,
  indexXirr,
  strong = false,
}: {
  label: string;
  value: number;
  indexValue: number;
  xirr: number | null;
  indexXirr: number | null;
  strong?: boolean;
}) => {
  const difference = value - indexValue;
  return (
    <TableRow className={cn(strong && 'font-medium')}>
      <TableCell className="w-full max-w-0 truncate" title={label}>
        {label}
      </TableCell>
      <TableCell className={NUMBER_CELL}>
        <p>{rupees(value)}</p>
        <p className="text-muted-foreground text-xs">{rupees(indexValue)}</p>
      </TableCell>
      <TableCell className={cn(NUMBER_CELL, toneFor(Math.round(difference)))}>
        {signedRupees(difference)}
      </TableCell>
      <TableCell className={NUMBER_CELL}>
        <p>{xirrLabel(xirr)}</p>
        <p className="text-muted-foreground text-xs">{xirrLabel(indexXirr)}</p>
      </TableCell>
    </TableRow>
  );
};

export const IndexComparison = ({
  analysis,
  benchmark,
}: {
  analysis: Analysis;
  benchmark: Benchmark;
}) => {
  const difference = benchmark.total.value - benchmark.total.indexValue;
  const funds = analysis.funds.flatMap((fund) => {
    const result = benchmark.funds.find((item) => item.schemeCode === fund.schemeCode);
    return result === undefined ? [] : [{ fund, result }];
  });
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground text-sm">
          The same rupees on the same dates, put into a Nifty 50 index fund instead. Your funds are{' '}
          <span className={cn('font-medium', toneFor(Math.round(difference)))}>
            {verdictFor(difference)} the index by {rupees(Math.abs(difference))}
          </span>{' '}
          ({xirrLabel(benchmark.total.xirr)} XIRR against {xirrLabel(benchmark.total.indexXirr)}).
        </p>
      </div>
      <GainLossChart
        labels={{
          value: 'Your funds',
          base: 'In the index',
          extra: 'Invested so far',
          difference: 'Difference',
          relative: 'Relative to the index',
        }}
        points={benchmark.timeline.map((point) => ({
          date: point.date,
          value: point.value,
          base: point.indexValue,
          extra: point.invested,
        }))}
        title={{
          rupees: 'Your funds minus the index, over time',
          percent: 'How far ahead of the index, in %',
        }}
      />
      <p className="text-muted-foreground text-xs">
        Each cell shows your fund first, and the index below it.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fund</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead className="text-right">XIRR</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {funds.map(({ fund, result }) => (
              <ComparisonRow
                key={fund.schemeCode}
                indexValue={result.indexValue}
                indexXirr={result.indexXirr}
                label={fund.schemeName}
                value={fund.value}
                xirr={fund.xirr}
              />
            ))}
            <ComparisonRow
              indexValue={benchmark.total.indexValue}
              indexXirr={benchmark.total.indexXirr}
              label="All your funds"
              strong
              value={benchmark.total.value}
              xirr={benchmark.total.xirr}
            />
          </TableBody>
        </Table>
      </div>
    </section>
  );
};
