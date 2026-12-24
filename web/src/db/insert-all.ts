import type { AnyTable, Database, Query } from './dialect';

const MAX_VALUES_PER_INSERT = 2000;

export const insertAll = <T extends AnyTable>(
  db: Database,
  table: T,
  rows: T['$inferInsert'][],
): Query[] => {
  const columns = Object.keys(rows[0] ?? {}).length + 1;
  const rowsPerInsert = Math.max(1, Math.floor(MAX_VALUES_PER_INSERT / columns));
  const inserts: Query[] = [];
  for (let start = 0; start < rows.length; start += rowsPerInsert) {
    inserts.push(db.insert(table).values(rows.slice(start, start + rowsPerInsert)));
  }
  return inserts;
};
