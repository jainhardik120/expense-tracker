import { fromZonedTime } from 'date-fns-tz';
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

import { offsetChanges } from './offsets';

const PERIOD_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;

export type PeriodUnit = (typeof PERIOD_UNITS)[number];

export const asPeriodUnit = (value: string): PeriodUnit => {
  const unit = PERIOD_UNITS.find((candidate) => candidate === value);
  if (unit === undefined) {
    throw new Error(`Cannot group by ${value}`);
  }
  return unit;
};

const SPACE = sql` `;

const offsetExpression = (column: SQLWrapper, timeZone: string): SQL => {
  const [first, ...later] = offsetChanges(timeZone);
  if (later.length === 0) {
    return sql.raw(String(first.offset));
  }
  const branches = later
    .toReversed()
    .map(
      ({ from, offset }) =>
        sql`WHEN ${column} >= ${sql.raw(String(from))} THEN ${sql.raw(String(offset))}`,
    );
  return sql`CASE ${sql.join(branches, SPACE)} ELSE ${sql.raw(String(first.offset))} END`;
};

const localSeconds = (column: SQLWrapper, timeZone: string) =>
  sql`(${column} + ${offsetExpression(column, timeZone)}) / 1000.0`;

export const localDay = (column: SQLWrapper, timeZone: string) =>
  sql<string>`date(${localSeconds(column, timeZone)}, 'unixepoch')`;

const PERIOD_FORMATS = {
  day: '%Y-%m-%dT00:00:00',
  month: '%Y-%m-01T00:00:00',
  year: '%Y-01-01T00:00:00',
} as const;

const periodText = (column: SQLWrapper, unit: PeriodUnit, timeZone: string): SQL => {
  if (unit === 'week') {
    return sql`date(${localDay(column, timeZone)}, 'weekday 0', '-6 days') || 'T00:00:00'`;
  }
  if (unit === 'quarter') {
    const day = localDay(column, timeZone);
    return sql`date(${day}, 'start of month', '-' || ((strftime('%m', ${day}) - 1) % 3) || ' months') || 'T00:00:00'`;
  }
  return sql`strftime('${sql.raw(PERIOD_FORMATS[unit])}', ${localSeconds(column, timeZone)}, 'unixepoch')`;
};

export const localPeriodStart = (column: SQLWrapper, unit: PeriodUnit, timeZone: string) =>
  sql<Date>`${periodText(column, unit, timeZone)}`.mapWith((value: string) =>
    fromZonedTime(value, timeZone),
  );
