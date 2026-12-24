import { createDatabase } from '@/db/dialect';
import logger from '@/lib/logger';

export type { Database } from '@/db/dialect';

export const db = createDatabase(
  logger.isDebugEnabled()
    ? {
        logQuery: (query, params) => {
          logger.debug(`Query Executed`, { query, params });
        },
      }
    : false,
);
