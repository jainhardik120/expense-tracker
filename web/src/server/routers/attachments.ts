import { z } from 'zod';

import { readAttachment, type OcrLine } from '@/lib/attachments/read';
import { getTimezone, isValidTimeZone } from '@/lib/date';
import { findAttachmentMatches } from '@/server/helpers/attachments/match';
import { pdfText, readPdfLines } from '@/server/helpers/attachments/pdf';
import {
  createAttachment,
  listAttachments,
  removeAttachment,
} from '@/server/helpers/attachments/store';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';

const MAX_BASE64_LENGTH = 20_971_520;
const MAX_TEXT_LENGTH = 20_000;
const MAX_LINES = 2000;
const PDF_TYPE = 'application/pdf';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

const readingSchema = z.object({
  amount: z.number().nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  cardLast4: z.string().nullable(),
  reference: z.string().nullable(),
  merchant: z.string().nullable(),
  capturedAt: z.string().nullable(),
});

const lineSchema = z.object({
  text: z.string(),
  box: z
    .object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() })
    .nullish(),
});

const statementCandidateSchema = z.object({
  id: z.string(),
  statementKind: z.string(),
  amount: z.number(),
  createdAt: z.date(),
  accountName: z.string().nullable(),
  friendName: z.string().nullable(),
  category: z.string(),
  tags: z.array(z.string()),
  attachmentCount: z.number(),
  score: z.number(),
  reasons: z.array(z.string()),
});

const smsCandidateSchema = z.object({
  id: z.string(),
  amount: z.number(),
  type: z.string(),
  merchant: z.string().nullable(),
  bankName: z.string(),
  accountLast4: z.string().nullable(),
  createdAt: z.date(),
  attachmentCount: z.number(),
  score: z.number(),
  reasons: z.array(z.string()),
});

const attachmentSchema = z.object({
  id: z.string(),
  statementId: z.string().nullable(),
  smsNotificationId: z.string().nullable(),
  fileName: z.string(),
  mimeType: z.string(),
  size: z.number(),
  reading: readingSchema.nullable(),
  createdAt: z.date(),
});

const resolveTimeZone = async (requested: string | null | undefined) =>
  requested !== null && requested !== undefined && isValidTimeZone(requested)
    ? requested
    : getTimezone();

const linesFrom = async (pdf: string | null | undefined, lines: OcrLine[]) => {
  if (pdf === null || pdf === undefined) {
    return lines;
  }
  const read = await readPdfLines(Buffer.from(pdf, 'base64'));
  return read.length === 0 ? lines : read;
};

const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(new Date());

export const attachmentsRouter = createTRPCRouter({
  match: protectedProcedure
    .meta({ openapi: { method: 'POST', path: '/attachments/match' } })
    .input(
      z.object({
        lines: z.array(lineSchema).max(MAX_LINES).default([]),
        pdf: z.base64().max(MAX_BASE64_LENGTH).nullish(),
        fileName: z.string().nullish(),
        capturedAt: z.string().nullish(),
        reading: readingSchema.partial().nullish(),
        query: z.string().nullish(),
        timeZone: z.string().nullish(),
      }),
    )
    .output(
      z.object({
        reading: readingSchema,
        statements: z.array(statementCandidateSchema),
        sms: z.array(smsCandidateSchema),
        suggestion: z.object({ kind: z.enum(['statement', 'sms']), id: z.string() }).nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const timeZone = await resolveTimeZone(input.timeZone);
      const today = todayIn(timeZone);
      const reading = {
        ...readAttachment({
          lines: await linesFrom(input.pdf, input.lines),
          fileName: input.fileName,
          capturedAt: input.capturedAt,
          today,
        }),
        ...input.reading,
      };
      const matches = await findAttachmentMatches(ctx.db, ctx.user.id, {
        reading,
        query: input.query ?? null,
        timeZone,
        today,
      });
      return { reading, ...matches };
    }),
  create: protectedProcedure
    .meta({ openapi: { method: 'POST', path: '/attachments' } })
    .input(
      z.object({
        statementId: z.string().nullish(),
        smsNotificationId: z.string().nullish(),
        fileName: z.string().min(1),
        mimeType: z.enum(ALLOWED_TYPES),
        data: z.base64().max(MAX_BASE64_LENGTH),
        reading: readingSchema.nullish(),
        text: z.string().max(MAX_TEXT_LENGTH).nullish(),
      }),
    )
    .output(z.object({ id: z.string(), duplicate: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const data = Buffer.from(input.data, 'base64');
      const lines = input.mimeType === PDF_TYPE ? await readPdfLines(data) : [];
      const read =
        lines.length === 0
          ? null
          : readAttachment({
              lines,
              fileName: input.fileName,
              today: todayIn(await getTimezone()),
            });
      return createAttachment(ctx.db, ctx.user.id, {
        statementId: input.statementId ?? null,
        smsNotificationId: input.smsNotificationId ?? null,
        fileName: input.fileName,
        mimeType: input.mimeType,
        data,
        reading: input.reading ?? read,
        text: lines.length === 0 ? (input.text ?? null) : pdfText(lines),
      });
    }),
  list: protectedProcedure
    .meta({ openapi: { method: 'GET', path: '/attachments' } })
    .input(z.object({ statementId: z.string().nullish(), smsNotificationId: z.string().nullish() }))
    .output(z.array(attachmentSchema))
    .query(({ ctx, input }) =>
      listAttachments(ctx.db, ctx.user.id, {
        statementId: input.statementId ?? null,
        smsNotificationId: input.smsNotificationId ?? null,
      }),
    ),
  remove: protectedProcedure
    .meta({ openapi: { method: 'DELETE', path: '/attachments/{id}' } })
    .input(z.object({ id: z.string() }))
    .output(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => removeAttachment(ctx.db, ctx.user.id, input.id)),
});
