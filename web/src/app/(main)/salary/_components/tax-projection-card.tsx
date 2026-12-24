'use client';

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatCurrency } from '@/lib/format';
import { formatTaxRate } from '@/lib/salary';

import { TaxProjectionDialog } from './salary-dialogs';
import { type SalaryData } from './shared';

export const TaxProjectionCard = ({ data }: { data: SalaryData }) => {
  const { tax, actualTds } = data.summary;
  const remaining = tax.totalTax - actualTds;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tax projection</CardTitle>
        <CardDescription>What each part of your income adds to the year’s tax.</CardDescription>
        <CardAction>
          <TaxProjectionDialog data={data} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {data.taxLayers.map((layer) => (
          <div key={layer.key} className="flex items-baseline justify-between gap-4">
            <span className="text-muted-foreground">
              {layer.name}
              {layer.isEstimate ? ' (estimate)' : ''}
            </span>
            <span className="whitespace-nowrap tabular-nums">
              <span className="text-muted-foreground mr-2 text-xs">
                {formatTaxRate(layer.tax, layer.amount)}
              </span>
              <span className="font-medium">{formatCurrency(layer.tax)}</span>
            </span>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t pt-3 font-semibold">
          <span>Projected tax</span>
          <span className="tabular-nums">{formatCurrency(tax.totalTax)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-muted-foreground">Deducted so far</span>
          <span className="font-medium tabular-nums">− {formatCurrency(actualTds)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t pt-3 font-semibold">
          <span>{remaining < 0 ? 'Estimated refund' : 'Estimated remaining'}</span>
          <span className="tabular-nums">{formatCurrency(Math.abs(remaining))}</span>
        </div>
      </CardContent>
    </Card>
  );
};
