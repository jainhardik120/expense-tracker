import { ZonedDate } from '@/components/zoned-date';
import { formatCurrency } from '@/lib/format';
import { formatTaxRate } from '@/lib/salary';
import { PERCENTAGE_DIVISOR } from '@/types';

import { type SalaryData } from './shared';

const RUPEES_PER_LAKH = 100_000;
const SCALE_STEP = 400_000;

export const TaxStack = ({ data }: { data: SalaryData }) => {
  const { slabs, taxableIncome } = data.summary.tax;
  const topSlab = slabs.at(-1)?.lower ?? 0;
  const scale = Math.max(Math.ceil(taxableIncome / SCALE_STEP) * SCALE_STEP, topSlab + SCALE_STEP);
  const percent = (value: number) => `${(value / scale) * PERCENTAGE_DIVISOR}%`;

  return (
    <div className="space-y-3">
      <div className="text-muted-foreground relative h-4 text-xs">
        {slabs.map((slab) => (
          <span
            key={slab.lower}
            className="absolute text-center"
            style={{
              left: percent(slab.lower),
              width: percent((slab.upper ?? scale) - slab.lower),
            }}
          >
            {slab.rate * PERCENTAGE_DIVISOR}%
          </span>
        ))}
      </div>
      {data.taxLayers.map((layer) => (
        <div key={layer.key} className="space-y-1">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-sm font-medium">{layer.name}</p>
              <p className="text-muted-foreground text-xs">
                {layer.date === null ? null : <ZonedDate value={layer.date} />}
                {layer.isEstimate ? ' · estimate' : ''}
                {layer.key === 'salary' ? 'Whole year, after deductions' : ''}
                {layer.key === 'outside' ? 'Interest, sales and other income' : ''}
              </p>
            </div>
            <div className="text-right whitespace-nowrap tabular-nums">
              <p className="text-sm font-medium">{formatCurrency(layer.tax)} tax</p>
              <p className="text-muted-foreground text-xs">
                on {formatCurrency(layer.to - layer.from)} ·{' '}
                {formatTaxRate(layer.tax, layer.to - layer.from)}
              </p>
            </div>
          </div>
          <div className="bg-muted relative h-4 overflow-hidden rounded">
            {slabs.slice(1).map((slab) => (
              <span
                key={slab.lower}
                className="bg-border absolute inset-y-0 w-px"
                style={{ left: percent(slab.lower) }}
              />
            ))}
            <span
              className={`absolute inset-y-0 min-w-1 rounded-sm ${
                layer.isEstimate
                  ? 'border-primary bg-primary/30 border border-dashed'
                  : 'bg-primary'
              }`}
              style={{ left: percent(layer.from), width: percent(layer.to - layer.from) }}
            />
          </div>
        </div>
      ))}
      <div className="text-muted-foreground relative h-4 text-xs">
        {slabs.slice(1).map((slab) => (
          <span
            key={slab.lower}
            className="absolute -translate-x-1/2"
            style={{ left: percent(slab.lower) }}
          >
            {slab.lower / RUPEES_PER_LAKH}L
          </span>
        ))}
      </div>
    </div>
  );
};
