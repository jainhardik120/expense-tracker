import { randomInt } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { type Database, type Query, runTogether } from './dialect/client';
import { writeVersions } from './schema';

const MAX_ATTEMPTS = 60;
const RETRY_DELAY_MS = 10;
const MAX_RETRY_DELAY_MS = 60;
const MAX_DOUBLINGS = 3;
const CONFLICT = 'write_versions.version';

type Rows<T> = T extends PromiseLike<infer R> ? R : never;

export type Queue = <T extends Query>(write: T) => { rows: () => Rows<T> };

export const messagesOf = (error: unknown): string =>
  error instanceof Error ? `${error.message} ${messagesOf(error.cause)}` : '';

const claimVersion = (db: Database, userId: string, seen: number) =>
  db
    .insert(writeVersions)
    .values({ userId, version: 1 })
    .onConflictDoUpdate({
      target: writeVersions.userId,
      set: {
        version: sql`CASE WHEN ${writeVersions.version} = ${seen} THEN ${writeVersions.version} + 1 ELSE NULL END`,
      },
    });

const attempt = async <R>(
  db: Database,
  userId: string,
  prepare: (queue: Queue) => Promise<() => R>,
): Promise<R> => {
  const current = await db
    .select({ version: writeVersions.version })
    .from(writeVersions)
    .where(eq(writeVersions.userId, userId));
  const writes: Query[] = [];
  let committed: unknown[][] | null = null;
  const queue: Queue = (write) => {
    const position = writes.push(write);
    return {
      rows: () => {
        if (committed === null) {
          throw new Error('The writes are not committed yet');
        }
        return committed[position] as Rows<typeof write>;
      },
    };
  };
  const finish = await prepare(queue);
  committed =
    writes.length === 0
      ? []
      : await runTogether(db, [claimVersion(db, userId, current.at(0)?.version ?? 0), ...writes]);
  return finish();
};

export const atomic = async <R>(
  db: Database,
  userId: string,
  prepare: (queue: Queue) => Promise<() => R>,
): Promise<R> => {
  for (let tries = 1; ; tries += 1) {
    try {
      return await attempt(db, userId, prepare);
    } catch (error) {
      if (tries >= MAX_ATTEMPTS || !messagesOf(error).includes(CONFLICT)) {
        throw error;
      }
      await new Promise((resolve) => {
        setTimeout(
          resolve,
          Math.min(
            MAX_RETRY_DELAY_MS,
            randomInt(RETRY_DELAY_MS, RETRY_DELAY_MS * 2 ** Math.min(tries, MAX_DOUBLINGS)),
          ),
        );
      });
    }
  }
};
