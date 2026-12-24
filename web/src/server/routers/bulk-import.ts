import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { runTogether } from '@/db/dialect';
import { insertAll } from '@/db/insert-all';
import { bankAccount, friendsProfiles, statements } from '@/db/schema';
import { getTimezone } from '@/lib/date';
import type { Database } from '@/lib/db';
import { type CsvStatement, readCsvRow } from '@/server/helpers/csv-import';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';

const csvRowSchema = z.object({
  amount: z.string(),
  category: z.string(),
  date: z.string(),
  statementKind: z.string(),
  accountName: z.string().optional(),
  friendName: z.string().optional(),
  tag: z.string().optional(),
});

const bulkImportSchema = z.object({
  rows: z.array(csvRowSchema),
  dateFormat: z.string(),
});

const readRows = async (
  db: Database,
  userId: string,
  { rows, dateFormat }: z.infer<typeof bulkImportSchema>,
) => {
  const [timezone, accounts, friends] = await Promise.all([
    getTimezone(),
    db
      .select({ id: bankAccount.id, name: bankAccount.accountName })
      .from(bankAccount)
      .where(eq(bankAccount.userId, userId)),
    db
      .select({ id: friendsProfiles.id, name: friendsProfiles.name })
      .from(friendsProfiles)
      .where(eq(friendsProfiles.userId, userId)),
  ]);
  const byName = (entries: { id: string; name: string }[]) =>
    new Map(entries.map((entry) => [entry.name.trim().toLowerCase(), entry.id]));
  const context = {
    dateFormat,
    timezone,
    accountIds: byName(accounts),
    friendIds: byName(friends),
  };

  const valid: CsvStatement[] = [];
  const invalid: { row: number; errors: string[] }[] = [];
  rows.forEach((row, index) => {
    const { errors, statement } = readCsvRow(row, context);
    if (statement === null) {
      invalid.push({ row: index + 1, errors });
    } else {
      valid.push(statement);
    }
  });
  return { valid, invalid };
};

export const bulkImportRouter = createTRPCRouter({
  validateCsv: protectedProcedure.input(bulkImportSchema).mutation(async ({ ctx, input }) => {
    const { valid, invalid } = await readRows(ctx.db, ctx.user.id, input);
    return { valid: valid.length, invalid };
  }),

  importStatements: protectedProcedure.input(bulkImportSchema).mutation(async ({ ctx, input }) => {
    const { valid, invalid } = await readRows(ctx.db, ctx.user.id, input);
    if (invalid.length > 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Nothing was imported. Row ${invalid[0].row}: ${invalid[0].errors.join('. ')}`,
      });
    }
    await runTogether(
      ctx.db,
      insertAll(
        ctx.db,
        statements,
        valid.map((statement) => ({ ...statement, userId: ctx.user.id })),
      ),
    );
    return { imported: valid.length };
  }),
});
