'use client';

import { useMemo, useState } from 'react';

import { useRouter } from 'next/navigation';

import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';

import LineChart from '@/components/line-chart';
import MultiColorPieChart from '@/components/multi-color-pie-chart';
import { useTimezone } from '@/components/time-zone-setter';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer } from '@/components/ui/chart';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CATEGORICAL_PALETTE, OTHER_SLICE_COLOR } from '@/lib/chart-palette';
import { ALL_EXPENSES, writeChartScopeCookie } from '@/lib/chart-scope';
import { formatTruncatedDate, formatTruncatedPeriodSpan, periodStartsBetween } from '@/lib/date';
import { formatCurrency } from '@/lib/format';
import type {
  AggregatedAccountTransferSummary,
  AggregatedFriendTransferSummary,
  DateRange,
  DateTruncUnit,
} from '@/types';

const categoryColours = (categories: string[]) =>
  new Map(
    categories
      .toSorted((a, b) => a.localeCompare(b))
      .map((category, index) => [
        category,
        CATEGORICAL_PALETTE[index % CATEGORICAL_PALETTE.length],
      ]),
  );

const BALANCE_COLOR = '#2563eb';
const MONEY_IN_COLOR = '#059669';
const MONEY_OUT_COLOR = '#f59e0b';

const PERIOD_SPAN_KEY = 'periodSpan';

const periodSpanFromPayload = (payload: unknown): string | null => {
  if (!Array.isArray(payload)) {
    return null;
  }
  const [first] = payload as unknown[];
  if (typeof first !== 'object' || first === null || !('payload' in first)) {
    return null;
  }
  const row = (first as { payload: unknown }).payload;
  if (typeof row !== 'object' || row === null || !(PERIOD_SPAN_KEY in row)) {
    return null;
  }
  const span = (row as Record<string, unknown>)[PERIOD_SPAN_KEY];
  return typeof span === 'string' ? span : null;
};

const renderPeriodTooltipLabel = (value: unknown, payload: unknown) => {
  const label = typeof value === 'string' ? value : '';
  const span = periodSpanFromPayload(payload);
  if (span === null) {
    return <>{label}</>;
  }
  return (
    <div className="flex flex-col">
      <span>{span}</span>
      <span className="text-muted-foreground font-normal">{label}</span>
    </div>
  );
};

export const ExpensesLineChart = ({
  data,
  unit,
  range,
  allCategories,
  scope,
  scopeOptions,
}: {
  data: {
    date: Date;
    expenses: number;
    categoryWiseSummary: Record<
      string,
      { expenses: number; outsideTransactions: number } | undefined
    >;
  }[];
  unit: DateTruncUnit;
  range: DateRange;
  allCategories: string[];
  scope: string;
  scopeOptions: { id: string; name: string }[];
}) => {
  const timezone = useTimezone();
  const router = useRouter();
  const categoriesKey = allCategories.join('\u0000');
  const [selection, setSelection] = useState<{ key: string; categories: Set<string> }>(() => ({
    key: categoriesKey,
    categories: new Set(allCategories),
  }));
  if (selection.key !== categoriesKey) {
    setSelection({ key: categoriesKey, categories: new Set(allCategories) });
  }
  const selectedCategories = selection.categories;

  const toggleAllCategories = () => {
    setSelection((prev) => ({
      key: prev.key,
      categories:
        prev.categories.size === allCategories.length ? new Set() : new Set(allCategories),
    }));
  };

  const toggleCategory = (category: string) => {
    setSelection((prev) => {
      const next = new Set(prev.categories);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return { key: prev.key, categories: next };
    });
  };

  const colours = useMemo(() => categoryColours(allCategories), [allCategories]);

  const categoryWiseDataLabels = useMemo(() => {
    const labels: Record<string, { label: string; color: string }> = {};
    for (const category of selectedCategories) {
      labels[category] = {
        label: category,
        color: colours.get(category) ?? OTHER_SLICE_COLOR,
      };
    }
    return labels;
  }, [selectedCategories, colours]);

  const series = useMemo(() => {
    const byPeriod = new Map(data.map((row) => [row.date.getTime(), row]));
    return periodStartsBetween(range.start, range.end, unit, timezone).map(
      (date) =>
        byPeriod.get(date.getTime()) ?? {
          date,
          expenses: 0,
          categoryWiseSummary: {},
        },
    );
  }, [data, range, unit, timezone]);

  const chartData = useMemo(() => {
    return series.map((d) => {
      const filteredData: Record<string, string | number> = {
        date: formatTruncatedDate(d.date, unit, timezone),
      };
      if (unit !== 'day') {
        filteredData[PERIOD_SPAN_KEY] = formatTruncatedPeriodSpan(d.date, unit, timezone, range);
      }

      let total = 0;
      for (const category of selectedCategories) {
        const amount = d.categoryWiseSummary[category]?.expenses ?? 0;
        filteredData[category] = amount;
        total += amount;
      }

      if (selectedCategories.size > 0) {
        filteredData['total'] = total;
      }

      return filteredData;
    });
  }, [series, selectedCategories, unit, timezone, range]);

  const finalDataLabels = useMemo(() => {
    if (selectedCategories.size === 0) {
      return categoryWiseDataLabels;
    }
    return {
      ...categoryWiseDataLabels,
      total: { label: 'Total', color: 'var(--foreground)' },
    };
  }, [categoryWiseDataLabels, selectedCategories.size]);

  const allChecked = selectedCategories.size === allCategories.length;
  const someChecked = selectedCategories.size > 0 && selectedCategories.size < allCategories.length;

  let selectAllCheckboxState: boolean | 'indeterminate';
  if (allChecked) {
    selectAllCheckboxState = true;
  } else if (someChecked) {
    selectAllCheckboxState = 'indeterminate';
  } else {
    selectAllCheckboxState = false;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Expenses</CardTitle>
        <CardDescription>
          From: {formatTruncatedDate(range.start, unit, timezone)} To:{' '}
          {formatTruncatedDate(range.end, unit, timezone)}
        </CardDescription>
        {scopeOptions.length === 0 ? null : (
          <Select
            value={scope}
            onValueChange={(next) => {
              writeChartScopeCookie(next);
              router.refresh();
            }}
          >
            <SelectTrigger aria-label="Expenses to show" className="mt-2 h-8 w-full" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_EXPENSES}>All expenses</SelectItem>
              {scopeOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <div className="flex items-center space-x-2 border-b pb-2">
            <Checkbox
              checked={selectAllCheckboxState}
              id="toggle-all"
              onCheckedChange={toggleAllCategories}
            />
            <Label className="cursor-pointer font-semibold" htmlFor="toggle-all">
              Select All Categories
            </Label>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {allCategories.map((category) => (
              <div key={category} className="flex items-center space-x-2">
                <Checkbox
                  checked={selectedCategories.has(category)}
                  id={`category-${category}`}
                  onCheckedChange={() => {
                    toggleCategory(category);
                  }}
                />
                <Label className="cursor-pointer text-sm" htmlFor={`category-${category}`}>
                  <span
                    className="size-2.5 shrink-0 rounded-[2px]"
                    style={{ backgroundColor: colours.get(category) }}
                  />
                  {category}
                </Label>
              </div>
            ))}
          </div>
        </div>
        <LineChart
          data={{
            primaryAxis: {
              key: 'date',
              label: 'Date',
            },
            secondaryAxes: finalDataLabels,
            data: chartData,
          }}
          tooltipLabelFormatter={renderPeriodTooltipLabel}
        />
      </CardContent>
    </Card>
  );
};

export const CategoryExpensesPieChart = ({
  data,
  range,
  scope,
}: {
  data: { category: string; amount: number }[];
  range: DateRange;
  scope: { id: string; name: string } | null;
}) => {
  const router = useRouter();
  const colours = useMemo(() => categoryColours(data.map((entry) => entry.category)), [data]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Expenses by Category</CardTitle>
        {scope === null ? null : <CardDescription>{scope.name} only</CardDescription>}
      </CardHeader>
      <CardContent className="flex h-full flex-col">
        <MultiColorPieChart
          formatValue={formatCurrency}
          slices={data.map(({ category, amount }) => ({
            label: category,
            value: amount,
            color: colours.get(category),
          }))}
          onSelect={(category) => {
            const query = new URLSearchParams({
              category,
              date: `${String(range.start.getTime())},${String(range.end.getTime())}`,
              ...(scope === null ? {} : { line: scope.id }),
            });
            router.push(`/statements?${query.toString()}`);
          }}
        />
      </CardContent>
    </Card>
  );
};

type SummaryData = {
  myExpensesTotal: number;
  aggregatedAccountsSummaryData: AggregatedAccountTransferSummary;
  aggregatedFriendsSummaryData: AggregatedFriendTransferSummary;
};

const constructOverlayBarData = (data: SummaryData) => {
  const rawData = [
    {
      label: 'My Starting Balance',
      change:
        data.aggregatedAccountsSummaryData.startingBalance -
        data.aggregatedFriendsSummaryData.startingBalance,
      name: 'my-starting-balance',
      isBalance: true,
    },
    {
      label: 'Friend Starting Balance',
      change: data.aggregatedFriendsSummaryData.startingBalance,
      name: 'friend-starting-balance',
      isBalance: true,
    },
    {
      label: 'Outside Transactions',
      change:
        data.aggregatedAccountsSummaryData.outsideTransactions +
        (data.aggregatedAccountsSummaryData.friendTransactions -
          data.aggregatedFriendsSummaryData.friendTransactions),
      name: 'outside-transactions',
    },
    {
      label: 'Friend Transactions',
      change:
        data.aggregatedFriendsSummaryData.friendTransactions -
        data.aggregatedFriendsSummaryData.splits +
        data.aggregatedFriendsSummaryData.paidByFriend,
      name: 'friend-transactions',
    },
    {
      label: 'Expenses',
      change: -1 * data.myExpensesTotal,
      name: 'expenses',
    },
    {
      label: 'Friend Balance',
      change: data.aggregatedFriendsSummaryData.finalBalance,
      changeDirection: true,
      name: 'friend-balance',
      isBalance: true,
    },
    {
      label: 'My Balance',
      change:
        data.aggregatedAccountsSummaryData.finalBalance -
        data.aggregatedFriendsSummaryData.finalBalance,
      changeDirection: true,
      name: 'my-balance',
      isBalance: true,
    },
  ];

  let start = 0;
  return rawData.map((d) => {
    const flowColor = d.change < 0 ? MONEY_OUT_COLOR : MONEY_IN_COLOR;

    const a = start;
    if (d.changeDirection === true) {
      start -= d.change;
    } else {
      start += d.change;
    }
    const b = start;
    return {
      label: d.label,
      name: d.name,
      value: formatCurrency(d.change),
      color: d.isBalance === true ? BALANCE_COLOR : flowColor,
      range: [Math.min(a, b), Math.max(a, b)],
    };
  });
};

export const SummaryCard = ({ data }: { data: SummaryData }) => {
  const overlayBarData = useMemo(() => constructOverlayBarData(data), [data]);
  const chartConfig = useMemo(() => {
    return Object.fromEntries(
      overlayBarData.map((d) => [d.name, { label: d.label, color: d.color }]),
    );
  }, [overlayBarData]);
  const chartData = useMemo(() => {
    return overlayBarData.map((d) => {
      return { name: d.name, range: d.range, fill: `var(--color-${d.name})`, value: d.value };
    });
  }, [overlayBarData]);
  return (
    <Card className="col-span-1 md:col-span-2 xl:col-span-1">
      <CardHeader>
        <CardTitle>Summary</CardTitle>
      </CardHeader>
      <CardContent className="flex h-full flex-col">
        <ChartContainer className="mt-auto h-full" config={chartConfig}>
          <BarChart
            accessibilityLayer
            barCategoryGap={2}
            data={chartData}
            layout="vertical"
            margin={{
              left: 10,
              right: 100,
            }}
          >
            <XAxis dataKey="range" hide type="number" />
            <CartesianGrid horizontal={false} />
            <YAxis
              axisLine={false}
              dataKey="name"
              tickFormatter={(value) => chartConfig[value as keyof typeof chartConfig].label}
              tickLine={false}
              tickMargin={10}
              type="category"
              width={120}
            />
            <Bar dataKey="range" layout="vertical" radius={4}>
              <LabelList
                className="fill-foreground"
                dataKey="value"
                fontSize={12}
                offset={2}
                position="right"
              />
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
};
