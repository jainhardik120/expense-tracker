import { and, desc, eq, inArray, count as countRows } from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { smsNotifications } from '@/db/schema';
import { idFromContent } from '@/lib/content-id';
import { getTimezone } from '@/lib/date';
import { BULK_IMPORT_KINDS } from '@/lib/sms-bulk-import';
import { resolveSmsType } from '@/lib/sms-notification-rules';
import { bulkInsertFromNotifications, getBulkImportRows } from '@/server/helpers/sms-bulk-insert';
import { getPendingSmsEstimate } from '@/server/helpers/sms-estimate';
import { getHintSubject, getInsertHintsForOne } from '@/server/helpers/sms-hints';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import {
  createSmsNotificationSchema,
  smsNotificationListResponseSchema,
  smsNotificationListSchema,
} from '@/types';

import { buildQueryConditions } from '../helpers';

const bulkImportRowSchema = z.object({
  id: z.string(),
  date: z.string(),
  amount: z.number(),
  statementKind: z.enum(BULK_IMPORT_KINDS),
  accountId: z.string(),
  friendId: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
});

export const smsNotificationsRouter = createTRPCRouter({
  getPendingEstimate: protectedProcedure.query(({ ctx }) =>
    getPendingSmsEstimate(ctx.db, ctx.user.id),
  ),
  create: protectedProcedure
    .meta({
      openapi: {
        method: 'POST',
        path: '/sms-notifications',
      },
    })
    .input(createSmsNotificationSchema)
    .output(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const sameMessage = and(
        eq(smsNotifications.userId, ctx.user.id),
        eq(smsNotifications.sender, input.sender),
        eq(smsNotifications.smsBody, input.smsBody),
        eq(smsNotifications.amount, input.amount),
      );
      const existing = await ctx.db
        .select({ id: smsNotifications.id })
        .from(smsNotifications)
        .where(sameMessage)
        .limit(1);
      const alreadyStored = existing.at(0);
      if (alreadyStored !== undefined) {
        return alreadyStored;
      }
      const id = idFromContent([
        ctx.user.id,
        input.sender,
        input.smsBody,
        String(Number(input.amount)),
      ]);
      await ctx.db
        .insert(smsNotifications)
        .values({
          id,
          userId: ctx.user.id,
          ...{ ...input, timestamp: undefined },
          createdAt: input.timestamp,
          type: resolveSmsType(input.type, input.merchant, ctx.user.name),
          merchant: input.merchant ?? null,
          reference: input.reference ?? null,
          accountLast4: input.accountLast4 ?? null,
          fromAccount: input.fromAccount ?? null,
          toAccount: input.toAccount ?? null,
        })
        .onConflictDoNothing();
      return { id };
    }),
  list: protectedProcedure
    .meta({
      openapi: {
        method: 'GET',
        path: '/sms-notifications',
      },
    })
    .input(smsNotificationListSchema)
    .output(smsNotificationListResponseSchema)
    .query(async ({ ctx, input }) => {
      const conditions = buildQueryConditions(
        smsNotifications,
        ctx.user.id,
        input.start,
        input.end,
      );
      const status = input.status ?? [];
      if (status.length > 0) {
        conditions.push(inArray(smsNotifications.status, status));
      }
      const [{ count }] = await ctx.db
        .select({ count: countRows() })
        .from(smsNotifications)
        .where(and(...conditions));

      const offset = (input.page - 1) * input.perPage;
      const notifications = await ctx.db
        .select()
        .from(smsNotifications)
        .where(and(...conditions))
        .orderBy(desc(smsNotifications.createdAt))
        .limit(input.perPage)
        .offset(offset);

      const pageCount = Math.ceil(count / input.perPage);

      return {
        notifications,
        pageCount,
        rowsCount: count,
      };
    }),
  update: protectedProcedure
    .meta({
      openapi: {
        method: 'PATCH',
        path: '/sms-notifications/{id}',
      },
    })
    .output(z.object({ id: z.string() }))
    .input(
      z.object({
        id: z.string(),
        status: z.enum(['pending', 'inserted', 'junked']),
        statementId: z.string().nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const result = await atomic(ctx.db, ctx.user.id, (queue) =>
        Promise.resolve(
          queue(
            ctx.db
              .update(smsNotifications)
              .set({
                status: input.status,
                additionalAttributes: { statementId: input.statementId ?? undefined },
              })
              .where(
                and(eq(smsNotifications.id, input.id), eq(smsNotifications.userId, ctx.user.id)),
              )
              .returning({ id: smsNotifications.id }),
          ).rows,
        ),
      );
      if (result.length === 0) {
        throw new Error('SMS notification not found');
      }
      return result[0];
    }),
  getInsertHints: protectedProcedure
    .meta({
      openapi: {
        method: 'GET',
        path: '/sms-notifications/{id}/hints',
      },
    })
    .input(z.object({ id: z.string() }))
    .output(
      z.object({
        bankIdHint: z.array(z.string()),
        categoryHint: z.array(z.string()),
        tagsHint: z.array(z.string()),
      }),
    )
    .query(async ({ ctx, input }) => {
      const subject = await getHintSubject(ctx.db, ctx.user.id, input.id);
      const hints = await getInsertHintsForOne(ctx.db, ctx.user.id, subject);
      return {
        bankIdHint: hints.accountIds,
        categoryHint: hints.categories,
        tagsHint: hints.tags,
      };
    }),
  getBulkImportRows: protectedProcedure.query(async ({ ctx }) =>
    getBulkImportRows(ctx.db, ctx.user.id, await getTimezone()),
  ),
  bulkImport: protectedProcedure
    .input(z.object({ rows: z.array(bulkImportRowSchema).min(1) }))
    .mutation(async ({ ctx, input }) =>
      bulkInsertFromNotifications(ctx.db, ctx.user.id, input.rows, await getTimezone()),
    ),
});
