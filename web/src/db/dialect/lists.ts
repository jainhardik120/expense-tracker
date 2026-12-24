import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

const COMMA = sql`, `;

export type Expanded = { from: SQL; value: SQL<string> };

const expanded = (source: SQL, name: string): Expanded => ({
  from: sql`json_each(${source}) AS ${sql.identifier(name)}`,
  value: sql<string>`${sql.identifier(name)}.value`,
});

export const expandList = (list: SQLWrapper, name: string) => expanded(sql`${list}`, name);

export const expandValues = (values: SQLWrapper[], name: string) =>
  expanded(sql`json_array(${sql.join(values, COMMA)})`, name);

export const listOverlaps = (list: SQLWrapper, values: string[]): SQL => {
  const { from, value } = expandList(list, 'item');
  return sql`EXISTS (SELECT 1 FROM ${from} WHERE ${value} IN ${values})`;
};

export const listAppend = (list: SQLWrapper, value: string) =>
  sql`json_insert(${list}, '$[#]', ${value})`;

export const listLength = (list: SQLWrapper) => sql<number>`json_array_length(${list})`;

export const emptyList = sql<string[]>`'[]'`;

export const idFromText = (value: SQLWrapper) => sql<string>`${value}`;
