import { getCloudflareContext } from '@opennextjs/cloudflare';
import { sql } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { type DatabaseBinding, withPackedParams } from './binding';
import { createHttpBinding, httpDatabaseFromEnv } from './http-binding';

import type { BatchItem } from 'drizzle-orm/batch';

export type Database = DrizzleD1Database;
export type Query = BatchItem<'sqlite'>;

export const authProvider = 'sqlite';

type QueryLogger = { logQuery: (query: string, params: unknown[]) => void };

const clients = new WeakMap<object, Database>();

const httpDatabase = process.env.NODE_ENV === 'development' ? httpDatabaseFromEnv() : null;
const httpBinding = httpDatabase === null ? null : createHttpBinding(httpDatabase);

const currentClient = (logger: QueryLogger | false) => {
  const binding = httpBinding ?? (getCloudflareContext().env as { DB: DatabaseBinding }).DB;
  const existing = clients.get(binding);
  if (existing !== undefined) {
    return existing;
  }
  const created = drizzle(withPackedParams(binding) as unknown as Parameters<typeof drizzle>[0], {
    logger,
  }) as Database;
  clients.set(binding, created);
  return created;
};

export const createDatabase = (logger: QueryLogger | false): Database =>
  new Proxy({} as Database, {
    get: (_target, key) => Reflect.get(currentClient(logger), key) as unknown,
    has: (_target, key) => Reflect.has(currentClient(logger), key),
  });

export const runTogether = async (db: Database, queries: Query[]): Promise<unknown[][]> => {
  if (queries.length === 0) {
    return [];
  }
  const [first, ...rest] = queries;
  return (await db.batch([first, ...rest])) as unknown[][];
};

export const checkReferencesAtEnd = (db: Database): Query =>
  db.run(sql`PRAGMA defer_foreign_keys = true`);
