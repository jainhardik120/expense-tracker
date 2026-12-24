import { createHash, randomUUID } from 'node:crypto';

import { and, desc, eq, or, sql } from 'drizzle-orm';

import type { AttachmentReading } from '@/db/attributes';
import { attachments, smsNotifications, statements } from '@/db/schema';
import type { Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';

import { attachmentKey, deleteAttachmentObject, putAttachment } from './storage';

export type AttachmentTarget = { statementId: string | null; smsNotificationId: string | null };

export type NewAttachment = AttachmentTarget & {
  fileName: string;
  mimeType: string;
  data: Uint8Array;
  reading: AttachmentReading | null;
  text: string | null;
};

const assertTarget = async (db: Database, userId: string, target: AttachmentTarget) => {
  if (target.statementId === null && target.smsNotificationId === null) {
    throw new Error('Choose a statement or an SMS to attach the file to');
  }
  if (target.statementId !== null) {
    const found = await db
      .select({ id: statements.id })
      .from(statements)
      .where(and(eq(statements.id, target.statementId), eq(statements.userId, userId)))
      .limit(1);
    if (found.length === 0) {
      throw new Error('Statement not found');
    }
  }
  if (target.smsNotificationId !== null) {
    const found = await db
      .select({ statementId: smsNotifications.additionalAttributes })
      .from(smsNotifications)
      .where(
        and(eq(smsNotifications.id, target.smsNotificationId), eq(smsNotifications.userId, userId)),
      )
      .limit(1);
    if (found.length === 0) {
      throw new Error('SMS not found');
    }
  }
};

export const createAttachment = instrumentedFunction(
  'createAttachment',
  async (db: Database, userId: string, input: NewAttachment) => {
    await assertTarget(db, userId, input);
    const sha256 = createHash('sha256').update(input.data).digest('hex');
    const existing = await db
      .select({
        id: attachments.id,
        statementId: attachments.statementId,
        smsNotificationId: attachments.smsNotificationId,
      })
      .from(attachments)
      .where(and(eq(attachments.userId, userId), eq(attachments.sha256, sha256)))
      .limit(1);
    const duplicate = existing.at(0);
    if (duplicate !== undefined) {
      const sameTarget =
        duplicate.statementId === input.statementId ||
        (input.smsNotificationId !== null &&
          duplicate.smsNotificationId === input.smsNotificationId);
      if (!sameTarget) {
        throw new Error('This file is already attached to another transaction');
      }
      return { id: duplicate.id, duplicate: true };
    }
    const id = randomUUID();
    const objectKey = attachmentKey(userId, id);
    await putAttachment(objectKey, input.data, input.mimeType);
    await db.insert(attachments).values({
      id,
      userId,
      statementId: input.statementId,
      smsNotificationId: input.smsNotificationId,
      objectKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      size: input.data.byteLength,
      sha256,
      reading: input.reading,
      text: input.text,
    });
    return { id, duplicate: false };
  },
);

export const listAttachments = instrumentedFunction(
  'listAttachments',
  (db: Database, userId: string, target: AttachmentTarget) => {
    const conditions = [
      target.statementId === null ? undefined : eq(attachments.statementId, target.statementId),
      target.smsNotificationId === null
        ? undefined
        : eq(attachments.smsNotificationId, target.smsNotificationId),
    ].filter((condition) => condition !== undefined);
    return db
      .select({
        id: attachments.id,
        statementId: attachments.statementId,
        smsNotificationId: attachments.smsNotificationId,
        fileName: attachments.fileName,
        mimeType: attachments.mimeType,
        size: attachments.size,
        reading: attachments.reading,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.userId, userId),
          conditions.length === 0 ? sql`false` : or(...conditions),
        ),
      )
      .orderBy(desc(attachments.createdAt));
  },
);

export const getAttachment = async (db: Database, userId: string, id: string) => {
  const found = await db
    .select({
      objectKey: attachments.objectKey,
      fileName: attachments.fileName,
      mimeType: attachments.mimeType,
    })
    .from(attachments)
    .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
    .limit(1);
  return found.at(0) ?? null;
};

export const removeAttachment = instrumentedFunction(
  'removeAttachment',
  async (db: Database, userId: string, id: string) => {
    const deleted = await db
      .delete(attachments)
      .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
      .returning({ objectKey: attachments.objectKey });
    const row = deleted.at(0);
    if (row === undefined) {
      throw new Error('Attachment not found');
    }
    await deleteAttachmentObject(row.objectKey);
    return { id };
  },
);

export const moveSmsAttachments = (
  db: Pick<Database, 'update'>,
  userId: string,
  smsNotificationId: string,
  statementId: string,
) =>
  db
    .update(attachments)
    .set({ statementId })
    .where(
      and(eq(attachments.userId, userId), eq(attachments.smsNotificationId, smsNotificationId)),
    );
