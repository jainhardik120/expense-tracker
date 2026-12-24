import { randomUUID } from 'node:crypto';

import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';

import { checkReferencesAtEnd, insertionOrder, type Query, runTogether } from '@/db/dialect';
import { insertAll } from '@/db/insert-all';
import { dataImports } from '@/db/schema';
import type { Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';

import {
  conflictKey,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  planImport,
  type ExistingRows,
  type ExportFile,
  type ImportPlan,
  encodeTables,
  lookup,
} from './codec';
import { transferTables, type TransferTable } from './tables';

const MICROS_PER_MILLI = 1000;

const ownedRows = (db: Database, table: TransferTable, userId: string): SQL => {
  if (table.scope !== null) {
    const { column, parentId, parentUserId } = table.scope;
    return inArray(
      column,
      db.select({ id: parentId }).from(parentId.table).where(eq(parentUserId, userId)),
    );
  }
  if (table.userColumn === null) {
    throw new Error(`${table.name} does not belong to a user`);
  }
  return eq(table.userColumn, userId);
};

const toExported = (value: unknown) =>
  value instanceof Date ? value.getTime() * MICROS_PER_MILLI : value;

const readRows = (table: TransferTable, rows: unknown[]) =>
  (rows as Record<string, unknown>[]).map((row) =>
    table.columns.map((column) => toExported(row[column.key])),
  );

const selectAll = (db: Database, table: TransferTable, userId: string) => {
  return db
    .select(Object.fromEntries(table.columns.map(({ key, column }) => [key, column])))
    .from(table.table)
    .where(ownedRows(db, table, userId))
    .orderBy(...(table.orderBy === null ? [] : [asc(table.orderBy)]), insertionOrder(table.table));
};

const loadTables = async (db: Database, tables: TransferTable[], userId: string) => {
  const results = await runTogether(
    db,
    tables.map((table) => selectAll(db, table, userId)),
  );
  return Object.fromEntries(
    tables.map((table, index) => [table.name, readRows(table, results[index])]),
  );
};

export const exportUserData = instrumentedFunction(
  'exportUserData',
  async (db: Database, userId: string): Promise<ExportFile> => ({
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportId: randomUUID(),
    exportedAt: new Date().toISOString(),
    tables: encodeTables(await loadTables(db, transferTables, userId)),
  }),
);

const loadExisting = async (db: Database, userId: string, exportId: string) => {
  const conflictTables = transferTables.filter((table) => table.conflict !== null);
  const [stored, imports] = await Promise.all([
    loadTables(db, conflictTables, userId),
    db
      .select({ id: dataImports.id })
      .from(dataImports)
      .where(and(eq(dataImports.userId, userId), eq(dataImports.exportId, exportId))),
  ]);
  const existing: ExistingRows = {};
  for (const table of conflictTables) {
    const idIndex = table.columns.findIndex((column) => column.isId);
    const keyIndexes = (table.conflict?.key ?? []).map((name) =>
      table.columns.findIndex((column) => column.name === name),
    );
    existing[table.name] = new Map(
      stored[table.name].map((row) => [
        conflictKey(keyIndexes.map((index) => row[index])),
        idIndex === -1 ? null : String(row[idIndex]),
      ]),
    );
  }
  return { existing, alreadyImported: imports.length > 0 };
};

export type ImportSummary = {
  alreadyImported: boolean;
  exportedAt: string;
  counts: ImportPlan['counts'];
};

const insertQueries = (db: Database, table: TransferTable, plan: ImportPlan, userId: string) => {
  const planned = lookup(plan.rows, table.name) ?? [];
  const columns = table.columns.filter((column) => Object.hasOwn(planned[0] ?? {}, column.name));
  const rows = planned.map((row) => ({
    ...(table.ownedByUser ? { userId } : {}),
    ...Object.fromEntries(
      columns.map(({ key, name, kind }) => {
        const value = row[name];
        return [
          key,
          kind === 'timestamp' && typeof value === 'string' ? new Date(`${value}Z`) : value,
        ];
      }),
    ),
  }));
  return insertAll(db, table.table, rows);
};

const importQueries = (
  db: Database,
  plan: ImportPlan,
  file: ExportFile,
  userId: string,
): Query[] => [
  checkReferencesAtEnd(db),
  ...transferTables.flatMap((table) => insertQueries(db, table, plan, userId)),
  db.insert(dataImports).values({
    userId,
    exportId: file.exportId,
    exportedAt: new Date(file.exportedAt),
    counts: Object.fromEntries(
      Object.entries(plan.counts).map(([name, count]) => [name, count.imported]),
    ),
  }),
];

export const importUserData = instrumentedFunction(
  'importUserData',
  async (
    db: Database,
    userId: string,
    file: ExportFile,
    options: { dryRun: boolean },
  ): Promise<ImportSummary> => {
    const { existing, alreadyImported } = await loadExisting(db, userId, file.exportId);
    const plan = planImport(file, { userId, existing, newId: randomUUID });
    if (!options.dryRun && !alreadyImported) {
      await runTogether(db, importQueries(db, plan, file, userId));
    }
    return { alreadyImported, exportedAt: file.exportedAt, counts: plan.counts };
  },
);
