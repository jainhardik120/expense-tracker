import { type DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

import { Decimal } from 'decimal.js';

import { toMilliseconds } from './target-sql';

import type { SourceValue } from './source';
import type { ColumnKind, CopyTable } from './tables';

const matches = (source: SourceValue, target: unknown, kind: ColumnKind): boolean => {
  if (source === null || target === null) {
    return source === target;
  }
  if (kind === 'json') {
    return isDeepStrictEqual(JSON.parse(String(target)), source);
  }
  const value = source as string;
  if (kind === 'numeric' || kind === 'integer') {
    return new Decimal(value).equals(new Decimal(String(target)));
  }
  if (kind === 'timestamp') {
    return toMilliseconds(value) === String(target);
  }
  if (kind === 'boolean') {
    return (value === 'true' ? '1' : '0') === String(target);
  }
  return value === target;
};

export const compareTable = (database: DatabaseSync, table: CopyTable, rows: SourceValue[][]) => {
  const columns = table.columns.map((column) => `"${column.name}"`).join(', ');
  const copied = database
    .prepare(`SELECT ${columns} FROM "${table.name}" ORDER BY rowid`)
    .all()
    .map((row) => table.columns.map((column) => row[column.name]));
  const problems: string[] = [];
  if (copied.length !== rows.length) {
    problems.push(`${table.name}: ${rows.length} rows in the source, ${copied.length} copied`);
  }
  const differing = new Map<string, number>();
  rows.forEach((row, rowIndex) => {
    table.columns.forEach(({ name, kind }, index) => {
      if (rowIndex < copied.length && !matches(row[index], copied[rowIndex][index], kind)) {
        differing.set(name, (differing.get(name) ?? 0) + 1);
      }
    });
  });
  for (const [name, count] of differing) {
    problems.push(`${table.name}.${name}: ${count} values differ`);
  }
  return { cells: rows.length * table.columns.length, problems };
};
