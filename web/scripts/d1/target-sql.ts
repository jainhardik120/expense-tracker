import type { SourceValue } from './source';
import type { ColumnKind, CopyTable } from './tables';

const MAX_STATEMENT_BYTES = 90_000;
const PIECE_LENGTH = 20_000;
const MICROSECONDS_PER_MILLISECOND = BigInt('1000');

const isPlainNumber = (value: string) =>
  value.trim() === value && value !== '' && Number.isFinite(Number(value));

const text = (value: string) => `'${value.replaceAll("'", "''")}'`;

export const toMilliseconds = (microseconds: string) => {
  const value = BigInt(microseconds);
  const remainder =
    ((value % MICROSECONDS_PER_MILLISECOND) + MICROSECONDS_PER_MILLISECOND) %
    MICROSECONDS_PER_MILLISECOND;
  return ((value - remainder) / MICROSECONDS_PER_MILLISECOND).toString();
};

const literal = (value: SourceValue, kind: ColumnKind): string => {
  if (value === null) {
    return 'NULL';
  }
  if (kind === 'json') {
    return text(JSON.stringify(value));
  }
  if (typeof value !== 'string') {
    throw new Error(`Expected text for a ${kind} column`);
  }
  if (kind === 'boolean') {
    return value === 'true' ? '1' : '0';
  }
  if (kind === 'timestamp') {
    return toMilliseconds(value);
  }
  if (kind === 'numeric' || kind === 'integer') {
    if (!isPlainNumber(value)) {
      throw new Error(`Not a plain number: ${value}`);
    }
    return value;
  }
  return text(value);
};

const bytes = (value: string) => Buffer.byteLength(value, 'utf8');

const pieces = (value: string) => {
  const characters = Array.from(value);
  const result: string[] = [];
  for (let start = 0; start < characters.length; start += PIECE_LENGTH) {
    result.push(characters.slice(start, start + PIECE_LENGTH).join(''));
  }
  return result;
};

const oversizedRow = (table: CopyTable, row: SourceValue[], insert: string): string[] => {
  const idIndex = table.columns.findIndex((column) => column.name === 'id');
  const id = row[idIndex];
  if (typeof id !== 'string') {
    throw new Error(`${table.name} has an oversized row without an id`);
  }
  const appends: string[] = [];
  const values = row.map((value, index) => {
    const { name, kind } = table.columns[index];
    const full = literal(value, kind);
    if (bytes(full) <= PIECE_LENGTH || value === null || (kind !== 'json' && kind !== 'text')) {
      return full;
    }
    const raw = kind === 'json' ? JSON.stringify(value) : String(value);
    for (const piece of pieces(raw)) {
      appends.push(
        `UPDATE "${table.name}" SET "${name}" = "${name}" || ${text(piece)} WHERE "id" = ${text(id)};`,
      );
    }
    return "''";
  });
  return [`${insert}(${values.join(', ')});`, ...appends];
};

export const insertStatements = (table: CopyTable, rows: SourceValue[][]): string[] => {
  const columns = table.columns.map((column) => `"${column.name}"`).join(', ');
  const insert = `INSERT INTO "${table.name}" (${columns}) VALUES `;
  const statements: string[] = [];
  let pending: string[] = [];
  let size = bytes(insert);
  const flush = () => {
    if (pending.length > 0) {
      statements.push(`${insert}${pending.join(', ')};`);
      pending = [];
      size = bytes(insert);
    }
  };
  for (const row of rows) {
    const tuple = `(${row.map((value, index) => literal(value, table.columns[index].kind)).join(', ')})`;
    const tupleSize = bytes(tuple) + 2;
    if (bytes(insert) + tupleSize > MAX_STATEMENT_BYTES) {
      flush();
      statements.push(...oversizedRow(table, row, insert));
      continue;
    }
    if (size + tupleSize > MAX_STATEMENT_BYTES) {
      flush();
    }
    pending.push(tuple);
    size += tupleSize;
  }
  flush();
  return statements;
};
