'use client';

import { type ComponentProps } from 'react';

import { CartesianGrid, Line, LineChart as RechartsLineChart, XAxis } from 'recharts';

import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { formatCurrency } from '@/lib/format';

type ChartData = {
  primaryAxis: {
    key: string;
    label: string;
  };
  secondaryAxes: {
    [key: string]: {
      label: string;
      color: string;
    };
  };
  data: {
    [key: string]: number | string;
  }[];
};

const LineChart = ({
  data,
  tooltipLabelFormatter,
}: {
  data: ChartData;
  tooltipLabelFormatter?: ComponentProps<typeof ChartTooltipContent>['labelFormatter'];
}) => {
  return (
    <ChartContainer config={data.secondaryAxes}>
      <RechartsLineChart
        accessibilityLayer
        data={data.data}
        margin={{
          left: 12,
          right: 12,
        }}
      >
        <CartesianGrid vertical={false} />
        <XAxis axisLine={false} dataKey={data.primaryAxis.key} tickLine={false} tickMargin={8} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={tooltipLabelFormatter}
              valueFormatter={formatCurrency}
            />
          }
        />
        {Object.keys(data.secondaryAxes).map((key) => (
          <Line
            key={key}
            activeDot={{
              r: 6,
            }}
            dataKey={key}
            dot={false}
            stroke={data.secondaryAxes[key].color}
            strokeWidth={2}
            type="linear"
          />
        ))}
      </RechartsLineChart>
    </ChartContainer>
  );
};

export default LineChart;
