import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

import { statements } from './schema';

const SUM_DECIMALS = 6;

export const rounded = (value: SQLWrapper) =>
  sql<number>`ROUND(${value}, ${sql.raw(String(SUM_DECIMALS))})`.mapWith(Number);

export const totalOf = (value: SQLWrapper) => rounded(sql`COALESCE(SUM(${value}), 0)`);

export const orZero = (value: SQLWrapper) => sql<number>`COALESCE(${value}, 0)`.mapWith(Number);

export const nothing = <T = string>() => sql<T | null>`NULL`;

export const constant = <T extends string>(value: T) => sql<T>`'${sql.raw(value)}'`;

export const asText = (value: SQLWrapper) => sql<string>`CAST(${value} AS text)`;

export const isPresent = (value: SQLWrapper) => sql<boolean>`${value} IS NOT NULL`.mapWith(Boolean);

export const lowerCased = (value: SQLWrapper) => sql<string>`lower(${value})`;

export const nameOrder = (value: SQLWrapper): SQL => sql`lower(${value})`;

export const accountMovement = sql<number>`CASE WHEN ${statements.statementKind} = 'expense' THEN -${statements.amount} ELSE ${statements.amount} END`;
