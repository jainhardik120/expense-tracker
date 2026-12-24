import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

import { readSource } from './source';
import { copyTables, type CopyTable } from './tables';
import { insertStatements } from './target-sql';
import { compareTable } from './verify';

const PRIVATE_FILE = 0o600;
const PRIVATE_DIRECTORY = 0o700;

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    container: { type: 'string', default: 'expense-tracker-db' },
  },
});

if (values.out === undefined) {
  throw new Error('Pass --out <directory outside the repository>');
}

const parentsFirst = (tables: CopyTable[]) => {
  const byName = new Map(tables.map((table) => [table.name, table]));
  const ordered = new Set<CopyTable>();
  const visiting = new Set<string>();
  const visit = (table: CopyTable) => {
    if (ordered.has(table) || visiting.has(table.name)) {
      return;
    }
    visiting.add(table.name);
    for (const parent of table.parents) {
      const found = byName.get(parent);
      if (found !== undefined) {
        visit(found);
      }
    }
    ordered.add(table);
  };
  tables.forEach(visit);
  return [...ordered];
};

const tables = parentsFirst(copyTables());
const source = readSource(values.container, tables);
const rowsOf = (table: CopyTable) => source.tables.get(table.name) ?? [];
const data = [
  'PRAGMA defer_foreign_keys = true;',
  ...tables.flatMap((table) => insertStatements(table, rowsOf(table))),
];

mkdirSync(values.out, { recursive: true, mode: PRIVATE_DIRECTORY });
writeFileSync(join(values.out, 'data.json'), JSON.stringify(data), { mode: PRIVATE_FILE });
writeFileSync(join(values.out, 'data.sql'), `${data.join('\n')}\n`, { mode: PRIVATE_FILE });

const migrations = join(import.meta.dirname, '../../drizzle');
const database = new DatabaseSync(':memory:');
for (const file of readdirSync(migrations)
  .filter((name) => name.endsWith('.sql'))
  .sort((left, right) => left.localeCompare(right))) {
  database.exec(readFileSync(join(migrations, file), 'utf8'));
}
database.exec(`BEGIN;\n${data.join('\n')}\nCOMMIT;`);

const problems: string[] = [];
let cells = 0;
let rows = 0;
for (const table of tables) {
  const result = compareTable(database, table, rowsOf(table));
  cells += result.cells;
  rows += rowsOf(table).length;
  problems.push(...result.problems);
}
const orphans = database.prepare('PRAGMA foreign_key_check').all().length;
if (orphans > 0) {
  problems.push(`${orphans} rows point at a missing parent`);
}

const longest = Math.max(...data.map((statement) => Buffer.byteLength(statement, 'utf8')));
const report = (line: string) => process.stdout.write(`${line}\n`);
report(`${tables.length} tables, ${rows} rows, ${cells} values compared`);
report(`Longest statement ${longest} bytes`);
report(
  `Tables not in the schema: ${source.unmapped.length === 0 ? 'none' : source.unmapped.join(', ')}`,
);
report(problems.length === 0 ? 'Every value matches' : problems.join('\n'));
process.exitCode = problems.length === 0 ? 0 : 1;
