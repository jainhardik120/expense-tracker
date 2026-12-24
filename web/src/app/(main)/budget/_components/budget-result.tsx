'use client';

import { format } from 'date-fns';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { calendarDateForPicker } from '@/lib/budget-year';
import { DATE_FORMAT, formatCurrency } from '@/lib/format';
import type { YearDetail } from '@/types/router-outputs';

import { Row } from './budget-headline';

const HALF_RUPEE = 0.5;

const sumOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

export const BudgetResult = ({ detail }: { detail: YearDetail }) => {
  const { year, balance, balanceParts, openingBalance, incomeByLine, projection } = detail;
  const { balanceAtEnd, paidLater } = detail;
  const { goal, investedSoFar, commitmentsRemaining, pacePerMonth, budgetPerMonth, lines } =
    projection;

  const income = sumOf(Object.values(incomeByLine));
  const spent = sumOf(
    lines.filter((line) => line.allocationKind !== 'residual').map((line) => line.actual),
  );
  const available = openingBalance + income;
  const uncounted = balance - (available - spent - investedSoFar);
  const invests = lines.some((line) => line.allocationKind === 'residual');
  const againstGoal = investedSoFar - goal;
  const putAside = investedSoFar + balance;
  const day = (date: Date) => format(calendarDateForPicker(date), DATE_FORMAT.date);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>How the year closed</CardTitle>
          <CardDescription>
            {day(year.startDate)} to {day(year.endDate)}, plus anything you assigned to this year.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          <Row label="Carried in from last year" value={openingBalance} />
          <Row label="Income" value={income} />
          <Row label="Total available" rule strong value={available} />

          <div className="h-2" />
          <Row label="Spent" value={-spent} />
          {invests ? <Row label="Invested" value={-investedSoFar} /> : null}
          {Math.abs(uncounted) < HALF_RUPEE ? null : (
            <Row label="Not in any line" value={uncounted} />
          )}
          <Row label="Left from this year" rule strong value={balance} />
          {commitmentsRemaining === 0 ? null : (
            <>
              <Row label="Still to pay for this year" value={-commitmentsRemaining} />
              <Row
                label="Free to invest or carry over"
                rule
                strong
                value={balance - commitmentsRemaining}
              />
            </>
          )}
          <p className="text-muted-foreground pt-2 text-xs">
            On the last day you had {formatCurrency(balanceAtEnd)}:{' '}
            {formatCurrency(balanceParts.inAccounts)} in your accounts and{' '}
            {formatCurrency(Math.abs(balanceParts.owedToFriends))}{' '}
            {balanceParts.owedToFriends > 0 ? 'owed to friends' : 'owed to you by friends'}.
            {paidLater === 0
              ? ''
              : ` Since then ${formatCurrency(-paidLater)} has gone out for this year.`}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How it compared with the plan</CardTitle>
          <CardDescription>
            Your investment goal and monthly spending, against what happened.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {invests ? (
            <>
              <Row label="Invested" value={investedSoFar} />
              <Row label="Investment goal" value={goal} />
              <Row
                label={againstGoal < 0 ? 'Short of the goal' : 'Above the goal'}
                rule
                strong
                value={againstGoal}
              />
              <p className="text-muted-foreground pt-2 text-xs">
                Adding the {formatCurrency(balance)} left in your balance, you put aside{' '}
                {formatCurrency(putAside)} in all.
              </p>
              <div className="h-2" />
            </>
          ) : null}
          <Row label="Monthly spending you could adjust" note="average" value={pacePerMonth} />
          <Row label="Budget for it" note="per month" value={budgetPerMonth} />
          <Row
            label={pacePerMonth > budgetPerMonth ? 'Over each month' : 'Under each month'}
            rule
            strong
            value={budgetPerMonth - pacePerMonth}
          />
        </CardContent>
      </Card>
    </div>
  );
};
