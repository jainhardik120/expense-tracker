import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { atomic } from '@/db/atomic';
import { isPresent } from '@/db/expressions';
import { emailInboxes, inboundEmails, statementImports } from '@/db/schema';
import { type Database } from '@/lib/db';
import { env } from '@/lib/env';
import logger from '@/lib/logger';
import {
  generateInboxToken,
  getActiveInbox,
  inboundDomain,
  inboxAddress,
} from '@/server/helpers/inbound-email/inbox';
import { deleteObject } from '@/server/helpers/inbound-email/storage';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';

const RECENT_EMAILS = 100;

const requireDomain = () => {
  if (inboundDomain() === null) {
    throw new Error('Email forwarding is not configured on this server');
  }
};

const revokeActive = (db: Database, userId: string) =>
  db
    .update(emailInboxes)
    .set({ revokedAt: new Date() })
    .where(and(eq(emailInboxes.userId, userId), isNull(emailInboxes.revokedAt)));

const removeStoredCopies = async (objectKeys: Array<string | null>) => {
  const bucket = env.INBOUND_EMAIL_BUCKET;
  if (bucket === undefined) {
    return;
  }
  for (const objectKey of objectKeys) {
    if (objectKey !== null) {
      await deleteObject(bucket, objectKey).catch((error: unknown) => {
        logger.warn('Could not delete a stored inbound email', {
          objectKey,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
  }
};

const createInbox = (db: Database, userId: string) =>
  db.insert(emailInboxes).values({ userId, token: generateInboxToken() }).returning();

export const emailForwardingRouter = createTRPCRouter({
  getInbox: protectedProcedure.query(async ({ ctx }) => {
    const inbox = await getActiveInbox(ctx.db, ctx.user.id);
    return {
      configured: inboundDomain() !== null,
      inbox:
        inbox === null
          ? null
          : {
              address: inboxAddress(inbox.token),
              createdAt: inbox.createdAt,
              confirmationCode: inbox.confirmationCode,
              confirmationUrl: inbox.confirmationUrl,
              confirmationReceivedAt: inbox.confirmationReceivedAt,
            },
    };
  }),
  enable: protectedProcedure.mutation(({ ctx }) => {
    requireDomain();
    return atomic(ctx.db, ctx.user.id, async (queue) => {
      const existing = await getActiveInbox(ctx.db, ctx.user.id);
      if (existing !== null) {
        return () => ({ id: existing.id });
      }
      const created = queue(createInbox(ctx.db, ctx.user.id));
      return () => ({ id: created.rows()[0].id });
    });
  }),
  rotate: protectedProcedure.mutation(({ ctx }) => {
    requireDomain();
    return atomic(ctx.db, ctx.user.id, (queue) => {
      queue(revokeActive(ctx.db, ctx.user.id));
      const created = queue(createInbox(ctx.db, ctx.user.id));
      return Promise.resolve(() => ({ id: created.rows()[0].id }));
    });
  }),
  disconnect: protectedProcedure.mutation(async ({ ctx }) => {
    const removed = await atomic(ctx.db, ctx.user.id, (queue) => {
      queue(revokeActive(ctx.db, ctx.user.id));
      const deleted = queue(
        ctx.db
          .delete(inboundEmails)
          .where(eq(inboundEmails.userId, ctx.user.id))
          .returning({ objectKey: inboundEmails.objectKey }),
      );
      return Promise.resolve(deleted.rows);
    });
    await removeStoredCopies(removed.map((row) => row.objectKey));
  }),
  deleteEmails: protectedProcedure
    .input(z.object({ ids: z.array(z.uuid()).min(1).max(RECENT_EMAILS) }))
    .mutation(async ({ ctx, input }) => {
      const removed = await ctx.db
        .delete(inboundEmails)
        .where(and(eq(inboundEmails.userId, ctx.user.id), inArray(inboundEmails.id, input.ids)))
        .returning({ objectKey: inboundEmails.objectKey });
      await removeStoredCopies(removed.map((row) => row.objectKey));
      return removed.length;
    }),
  listEmails: protectedProcedure.query(async ({ ctx }) => {
    const [emails, imports] = await Promise.all([
      ctx.db
        .select({
          id: inboundEmails.id,
          receivedAt: inboundEmails.receivedAt,
          fromAddress: inboundEmails.fromAddress,
          subject: inboundEmails.subject,
          status: inboundEmails.status,
          rejectReason: inboundEmails.rejectReason,
          dkimVerdict: inboundEmails.dkimVerdict,
          dmarcVerdict: inboundEmails.dmarcVerdict,
          attachments: inboundEmails.attachments,
          storedRaw: isPresent(inboundEmails.objectKey),
        })
        .from(inboundEmails)
        .where(eq(inboundEmails.userId, ctx.user.id))
        .orderBy(desc(inboundEmails.receivedAt))
        .limit(RECENT_EMAILS),
      ctx.db
        .select({
          id: statementImports.id,
          status: statementImports.status,
          inboundEmailId: statementImports.inboundEmailId,
        })
        .from(statementImports)
        .where(
          and(eq(statementImports.userId, ctx.user.id), isNotNull(statementImports.inboundEmailId)),
        ),
    ]);
    return emails.map((email) => ({
      ...email,
      statementImports: imports
        .filter((entry) => entry.inboundEmailId === email.id)
        .map(({ id, status }) => ({ id, status })),
    }));
  }),
});
