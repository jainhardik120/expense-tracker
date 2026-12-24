import { sql } from 'drizzle-orm';
import {
  customType,
  integer,
  numeric as sqliteNumeric,
  sqliteTable,
  text,
  type AnySQLiteColumn,
  type SQLiteTable,
} from 'drizzle-orm/sqlite-core';

export {
  alias,
  check,
  getTableConfig,
  index,
  integer,
  primaryKey,
  SQLiteTable as Table,
  text,
  unionAll,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const createTable = sqliteTable;

export type AnyColumn = AnySQLiteColumn;
export type AnyTable = SQLiteTable;

export const uuid = customType<{ data: string; driverData: string }>({ dataType: () => 'text' });

export const uuidPrimaryKey = (name = 'id') =>
  uuid(name)
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export const numeric = (name: string) => sqliteNumeric(name);

export const boolean = (name: string) => integer(name, { mode: 'boolean' });

export const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

export const date = (name: string) => text(name);

export const json = (name: string) => text(name, { mode: 'json' });

export const textList = (name: string) => text(name, { mode: 'json' }).$type<string[]>();

export const authJson = (name: string) => text(name);

export const authTextList = (name: string) => text(name);

export const enumColumn = <const T extends readonly [string, ...string[]]>(values: T) =>
  Object.assign((name: string) => text(name, { enum: values }), { enumValues: values });

export type ColumnKind =
  'uuid' | 'numeric' | 'timestamp' | 'boolean' | 'json' | 'integer' | 'date' | 'text';

const COLUMN_KINDS: Partial<Record<string, ColumnKind>> = {
  SQLiteCustomColumn: 'uuid',
  SQLiteNumeric: 'numeric',
  SQLiteTimestamp: 'timestamp',
  SQLiteBoolean: 'boolean',
  SQLiteTextJson: 'json',
  SQLiteInteger: 'integer',
  SQLiteText: 'text',
};

export const columnKind = (columnType: string): ColumnKind => {
  const kind = COLUMN_KINDS[columnType];
  if (kind === undefined) {
    throw new Error(`Unknown column type ${columnType}`);
  }
  return kind;
};

export const insertionOrder = (table: AnyTable) => sql`${table}.rowid`;
