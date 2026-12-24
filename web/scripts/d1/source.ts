import { execFileSync } from 'node:child_process';

import type { ColumnKind, CopyTable } from './tables';

const KIB = 1024;
const MAX_OUTPUT = KIB * KIB * KIB;

const quote = (name: string) => `"${name}"`;

const sourceValue = (name: string, kind: ColumnKind) => {
  const column = quote(name);
  if (kind === 'timestamp') {
    return `(extract(epoch from ${column}) * 1000000)::bigint::text`;
  }
  if (kind === 'json') {
    return `to_jsonb(${column})`;
  }
  if (kind === 'text') {
    return `CASE WHEN jsonb_typeof(to_jsonb(${column})) IN ('array', 'object') THEN to_jsonb(${column})::text ELSE to_jsonb(${column}) #>> '{}' END`;
  }
  return `${column}::text`;
};

export type SourceValue = string | null | object;
export type SourceData = { tables: Map<string, SourceValue[][]>; unmapped: string[] };

export const readSource = (container: string, tables: CopyTable[]): SourceData => {
  const selects = tables.map((table) => {
    const values = table.columns.map(({ name, kind }) => sourceValue(name, kind)).join(', ');
    return `SELECT jsonb_build_array('${table.name}', jsonb_build_array(${values})) FROM ${quote(table.name)};`;
  });
  const script = [
    'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;',
    "SELECT jsonb_build_array('', to_jsonb(table_name)) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';",
    ...selects,
    'COMMIT;',
  ].join('\n');
  const output = execFileSync(
    '/usr/bin/docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'expense',
      '-d',
      'expense_tracker',
      '-v',
      'ON_ERROR_STOP=1',
      '-qAt',
    ],
    { input: script, maxBuffer: MAX_OUTPUT, encoding: 'utf8' },
  );
  const result = new Map<string, SourceValue[][]>(tables.map((table) => [table.name, []]));
  const unmapped: string[] = [];
  for (const line of output.split('\n').filter((text) => text !== '')) {
    const [name, row] = JSON.parse(line) as [string, SourceValue[] | string];
    if (typeof row === 'string') {
      if (!result.has(row)) {
        unmapped.push(row);
      }
    } else {
      result.get(name)?.push(row);
    }
  }
  return { tables: result, unmapped };
};
