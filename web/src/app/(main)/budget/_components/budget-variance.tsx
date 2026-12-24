'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency } from '@/lib/format';
import type { YearDetail } from '@/types/router-outputs';

type ProjectedLine = YearDetail['projection']['lines'][number];

const SETTLED_COLUMNS = 2;
const FORECAST_COLUMNS = 4;

const Section = ({
  title,
  blurb,
  rows,
  total,
  tone,
  ended,
}: {
  title: string;
  blurb: string;
  rows: ProjectedLine[];
  total: number;
  tone: 'over' | 'under';
  ended: boolean;
}) => (
  <div>
    <p className="font-medium">{title}</p>
    <p className="text-muted-foreground mb-2 text-sm">{blurb}</p>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Line</TableHead>
          <TableHead className="text-right">Year budget</TableHead>
          <TableHead className="text-right">{ended ? 'Spent' : 'Spent so far'}</TableHead>
          {ended ? null : (
            <>
              <TableHead className="text-right">Still to come</TableHead>
              <TableHead className="text-right">Year total</TableHead>
            </>
          )}
          <TableHead className="text-right">Difference</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((line) => (
          <TableRow key={line.lineId}>
            <TableCell className="font-medium">{line.name}</TableCell>
            <TableCell className="text-muted-foreground text-right tabular-nums">
              {formatCurrency(line.yearBudget)}
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(line.actual)}</TableCell>
            {ended ? null : (
              <>
                <TableCell className="text-muted-foreground text-right tabular-nums">
                  {line.forecastRemaining === 0 ? '—' : formatCurrency(line.forecastRemaining)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(line.projectedSpend)}
                </TableCell>
              </>
            )}
            <TableCell
              className={`text-right tabular-nums ${
                tone === 'over' ? 'text-red-600' : 'text-green-600'
              }`}
            >
              {formatCurrency(Math.abs(line.variance))}
            </TableCell>
          </TableRow>
        ))}
        <TableRow>
          <TableCell className="font-semibold">Total</TableCell>
          <TableCell colSpan={ended ? SETTLED_COLUMNS : FORECAST_COLUMNS} />
          <TableCell
            className={`text-right font-semibold tabular-nums ${
              tone === 'over' ? 'text-red-600' : 'text-green-600'
            }`}
          >
            {formatCurrency(Math.abs(total))}
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
);

const VARIANCE_EPSILON = 0.5;

export const BudgetVariance = ({ detail }: { detail: YearDetail }) => {
  const { projection } = detail;
  const ended = detail.ended && projection.commitmentsRemaining === 0;
  const spendLines = projection.lines.filter((line) => line.allocationKind !== 'residual');
  const over = spendLines
    .filter((line) => line.variance > VARIANCE_EPSILON)
    .sort((a, b) => b.variance - a.variance);
  const under = spendLines.filter((line) => line.variance < -VARIANCE_EPSILON);
  const reserved = under
    .filter((line) => !line.unspentIsSaved)
    .sort((a, b) => a.variance - b.variance);
  const saved = under.filter((line) => line.unspentIsSaved).sort((a, b) => a.variance - b.variance);
  const overTotal = over.reduce((sum, line) => sum + line.variance, 0);
  const reservedTotal = reserved.reduce((sum, line) => sum + line.variance, 0);
  const savedTotal = saved.reduce((sum, line) => sum + line.variance, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where the saving went</CardTitle>
        <CardDescription>
          {ended
            ? 'The whole year, reconciled: what each line was budgeted against what it spent.'
            : 'The whole year, reconciled: what was budgeted against what will actually have been spent by December. Commitments still to come — loan instalments, recurring payments, the flight not yet booked — are counted, so this is the year-end position rather than the one today.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <Section
          blurb={
            ended
              ? 'This came out of what would otherwise have been invested.'
              : 'By the end of the year this will have come out of what would otherwise have been invested.'
          }
          ended={ended}
          rows={over}
          title="Over the plan for the year"
          tone="over"
          total={overTotal}
        />
        {saved.length === 0 ? null : (
          <Section
            blurb={
              ended
                ? 'Closed under budget, so this was free to invest.'
                : 'Will close under its budget with nothing more owed, so this goes to investment.'
            }
            ended={ended}
            rows={saved}
            title="Saved by spending less"
            tone="under"
            total={savedTotal}
          />
        )}
        {reserved.length === 0 ? null : (
          <Section
            blurb="Closes on budget once what is still owed has been paid."
            ended={ended}
            rows={reserved}
            title="On plan"
            tone="under"
            total={reservedTotal}
          />
        )}
      </CardContent>
    </Card>
  );
};
