import { useZonedFormat } from '@/hooks/use-zoned-format';
import { estimateFundsToday } from '@/lib/fund-estimate';
import { todayChange } from '@/lib/investment-holding';
import { api } from '@/server/react';
import { type RouterOutput } from '@/server/routers';
import { MS_PER_MINUTE } from '@/types';

type DashboardData = RouterOutput['investments']['getInvestmentsInitialData']['dashboard'];

const MUTUAL_FUNDS = 'mutual_funds';
const DAY_FORMAT = 'd MMM';
const DAY_KEY_FORMAT = 'yyyy-MM-dd';

export const useTodayChange = (dashboard: DashboardData) => {
  const zoned = useZonedFormat();
  const { data } = api.mutualFundAnalysis.getTodayEstimate.useQuery(undefined, {
    refetchInterval: MS_PER_MINUTE,
  });
  const dayKey = (date: Date | null | undefined) =>
    date === null || date === undefined ? null : zoned(date, DAY_KEY_FORMAT);
  const funds = dashboard.categoryBreakdown.find((item) => item.category === MUTUAL_FUNDS);
  const hasFunds = funds !== undefined && funds.openPositions > 0;
  const fundsAtNav = funds?.dayChange ?? 0;
  const others = dashboard.summary.dayChange - fundsAtNav;
  const fundsEstimate =
    data === undefined ? null : estimateFundsToday(dashboard.instrumentBreakdown, data.percents);
  const today = todayChange({
    others,
    fundsAtNav,
    fundsEstimate,
    navDay: dayKey(data?.navDate),
    estimateDay: dayKey(data?.estimateDate),
  });
  const isToday = !hasFunds || today.day === null || today.day === dayKey(new Date());
  const day = today.isEstimate ? data?.estimateDate : data?.navDate;
  const name = isToday ? 'Today' : `1D, ${zoned(day ?? null, DAY_FORMAT)}`;
  return {
    value: today.value,
    label: hasFunds && today.isEstimate ? `${name} (est.)` : name,
    others,
    funds: hasFunds
      ? {
          atNav: fundsAtNav,
          navLabel: zoned(data?.navDate ?? null, DAY_FORMAT),
          estimate: today.isEstimate ? fundsEstimate : null,
        }
      : null,
  };
};

export type TodayFigure = ReturnType<typeof useTodayChange>;
