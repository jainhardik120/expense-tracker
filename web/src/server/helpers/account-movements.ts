import { and, eq, type SQL, type SQLWrapper, sql } from 'drizzle-orm';

import { type AnyColumn } from '@/db/dialect';
import { accountMovement, rounded, totalOf } from '@/db/expressions';
import { bankAccount, selfTransferStatements, statements } from '@/db/schema';
import { type Database } from '@/lib/db';

export const balanceOfAccount = (
  db: Database,
  userId: string,
  accountId: SQLWrapper,
  within: (createdAt: AnyColumn) => SQL,
) => {
  const direct = db
    .select({ total: totalOf(accountMovement) })
    .from(statements)
    .where(and(eq(statements.accountId, accountId), within(statements.createdAt)));
  const transfers = (accountColumn: AnyColumn) =>
    db
      .select({ total: totalOf(selfTransferStatements.amount) })
      .from(selfTransferStatements)
      .where(
        and(
          eq(selfTransferStatements.userId, userId),
          eq(accountColumn, accountId),
          within(selfTransferStatements.createdAt),
        ),
      );
  return rounded(
    sql`${bankAccount.startingBalance} + (${direct}) + (${transfers(
      selfTransferStatements.toAccountId,
    )}) - (${transfers(selfTransferStatements.fromAccountId)})`,
  );
};
