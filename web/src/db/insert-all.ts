import type { AnyTable, Database, Query } from './dialect';

const MAX_VALUES_PER_INSERT = 2000;
const MAX_CHARACTERS_PER_INSERT = 100_000;

export const chunkRows = <Row extends object>(rows: Row[]): Row[][] => {
  const columns = Object.keys(rows[0] ?? {}).length + 1;
  const maxRows = Math.max(1, Math.floor(MAX_VALUES_PER_INSERT / columns));
  const chunks: Row[][] = [];
  let characters = 0;
  for (const row of rows) {
    const size = JSON.stringify(row).length;
    const current = chunks.at(-1);
    if (
      current === undefined ||
      current.length >= maxRows ||
      characters + size > MAX_CHARACTERS_PER_INSERT
    ) {
      chunks.push([row]);
      characters = size;
    } else {
      current.push(row);
      characters += size;
    }
  }
  return chunks;
};

export const insertAll = <T extends AnyTable>(
  db: Database,
  table: T,
  rows: T['$inferInsert'][],
): Query[] => chunkRows(rows).map((chunk) => db.insert(table).values(chunk));
