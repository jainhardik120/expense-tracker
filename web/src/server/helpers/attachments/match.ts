import { sql, type SQL } from 'drizzle-orm';

import type { AttachmentReading } from '@/db/attributes';
import { merchantNames, pickSuggestion, scoreCandidate } from '@/lib/attachments/score';
import type { Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';

const DATE_WINDOW_DAYS = 3;
const CAPTURE_WINDOW_DAYS = 45;
const SEARCH_WINDOW_DAYS = 365;
const RESULT_LIMIT = 30;
const AMOUNT_TOLERANCE = 0.005;
const TOGETHER_SECONDS = 2700;
const ISO_DATE_LENGTH = 10;
const DAY_MS = 86_400_000;

export type StatementCandidate = {
  id: string;
  statementKind: string;
  amount: number;
  createdAt: Date;
  accountName: string | null;
  friendName: string | null;
  category: string;
  tags: string[];
  attachmentCount: number;
  score: number;
  reasons: string[];
};

export type SmsCandidate = {
  id: string;
  amount: number;
  type: string;
  merchant: string | null;
  bankName: string;
  accountLast4: string | null;
  createdAt: Date;
  attachmentCount: number;
  score: number;
  reasons: string[];
};

export type MatchResult = {
  statements: StatementCandidate[];
  sms: SmsCandidate[];
  suggestion: { kind: 'statement' | 'sms'; id: string } | null;
};

type Window = { from: string; to: string };

const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, ISO_DATE_LENGTH);

const searchWindow = (reading: AttachmentReading, today: string, searching: boolean): Window => {
  if (reading.date !== null && !searching) {
    return {
      from: shiftDay(reading.date, -DATE_WINDOW_DAYS),
      to: shiftDay(reading.date, DATE_WINDOW_DAYS + 1),
    };
  }
  const anchor = reading.capturedAt?.slice(0, ISO_DATE_LENGTH) ?? today;
  return {
    from: shiftDay(anchor, -(searching ? SEARCH_WINDOW_DAYS : CAPTURE_WINDOW_DAYS)),
    to: shiftDay(anchor, 2),
  };
};

const localDay = (column: SQL, timeZone: string) =>
  sql`((${column} at time zone 'UTC') at time zone ${timeZone})::date`;

const localTime = (column: SQL, timeZone: string) =>
  sql`to_char((${column} at time zone 'UTC') at time zone ${timeZone}, 'HH24:MI')`;

const inWindow = (column: SQL, window: Window, timeZone: string) =>
  sql`${localDay(column, timeZone)} >= ${window.from}::date and ${localDay(column, timeZone)} < ${window.to}::date`;

const amountIs = (column: SQL, amount: number) =>
  sql`abs(${column}) between ${Math.floor(amount) - AMOUNT_TOLERANCE} and ${Math.ceil(amount) + AMOUNT_TOLERANCE}`;

const numericQuery = (query: string | null) => {
  if (query === null) {
    return null;
  }
  const value = Number(query.replaceAll(',', '').replace('₹', '').trim());
  return query.trim() !== '' && Number.isFinite(value) ? value : null;
};

type StatementRow = {
  id: string;
  statement_kind: string;
  amount: number;
  created_at: string;
  day: string;
  local_time: string;
  account_name: string | null;
  friend_name: string | null;
  category: string;
  tags: string[];
  sms_merchant: string | null;
  card_last4: string | null;
  reference: string | null;
  attachment_count: number;
};

type SmsRow = {
  id: string;
  amount: number;
  type: string;
  merchant: string | null;
  bank_name: string;
  account_last_4: string | null;
  created_at: string;
  day: string;
  local_time: string;
  reference: string | null;
  sms_body: string;
  attachment_count: number;
};

const statementRows = async (
  db: Database,
  userId: string,
  filter: SQL,
  timeZone: string,
): Promise<StatementRow[]> => {
  const result = await db.execute<StatementRow>(sql`
    select s.id, s."statementKind" as statement_kind, s.amount::float8 as amount,
      s.created_at::text as created_at, ${localDay(sql`s.created_at`, timeZone)}::text as day,
      ${localTime(sql`s.created_at`, timeZone)} as local_time,
      b.account_name, f.name as friend_name, s.category, s.tags, src.card_last4,
      (select n.reference from sms_notifications n
        where n.user_id = ${userId} and n.additional_attributes->>'statementId' = s.id::text
          and n.reference is not null limit 1) as reference,
      (select string_agg(n.merchant, ' ') from sms_notifications n
        where n.user_id = ${userId} and n.additional_attributes->>'statementId' = s.id::text) as sms_merchant,
      (select count(*) from attachments a where a.statement_id = s.id)::int as attachment_count
    from statements s
    left join bank_account b on b.id = s.account_id
    left join friends_profiles f on f.id = s.friend_id
    left join statement_sources src on src.account_id = s.account_id
    where s.user_id = ${userId} and ${filter}
    order by s.created_at desc
    limit ${RESULT_LIMIT}`);
  return result.rows;
};

const smsRows = async (
  db: Database,
  userId: string,
  filter: SQL,
  timeZone: string,
): Promise<SmsRow[]> => {
  const result = await db.execute<SmsRow>(sql`
    select n.id, n.amount::float8 as amount, n.type::text as type, n.merchant, n.bank_name,
      n.account_last_4, n."timestamp"::text as created_at,
      ${localDay(sql`n."timestamp"`, timeZone)}::text as day,
      ${localTime(sql`n."timestamp"`, timeZone)} as local_time, n.reference, n.sms_body,
      (select count(*) from attachments a where a.sms_notification_id = n.id)::int as attachment_count
    from sms_notifications n
    where n.user_id = ${userId} and n.status = 'pending' and ${filter}
    order by n."timestamp" desc
    limit ${RESULT_LIMIT}`);
  return result.rows;
};

const nearTime = (column: SQL, time: string, timeZone: string) =>
  sql`abs(extract(epoch from (((${column} at time zone 'UTC') at time zone ${timeZone})::time - ${time}::time))) <= ${TOGETHER_SECONDS}`;

const togetherWhen = (
  column: SQL,
  reading: AttachmentReading,
  window: Window,
  timeZone: string,
) => {
  if (reading.time !== null) {
    return sql`${inWindow(column, window, timeZone)} and ${nearTime(column, reading.time, timeZone)}`;
  }
  return reading.date === null ? null : sql`${localDay(column, timeZone)} = ${reading.date}::date`;
};

const likePattern = (name: string) => `%${name}%`;

const namePatterns = (merchant: string) =>
  sql`array[${sql.join(
    merchantNames(merchant).map((name) => sql`${likePattern(name)}`),
    sql`, `,
  )}]`;

const togetherStatements = (
  userId: string,
  reading: AttachmentReading,
  window: Window,
  timeZone: string,
) => {
  const when = togetherWhen(sql`s.created_at`, reading, window, timeZone);
  if (reading.amount === null || reading.merchant === null || when === null) {
    return null;
  }
  const patterns = namePatterns(reading.merchant);
  return sql.join(
    [
      when,
      sql`abs(s.amount) > ${Math.ceil(reading.amount)}`,
      sql`(array_to_string(s.tags, ' ') ilike any(${patterns}) or exists (select 1 from sms_notifications n
        where n.user_id = ${userId} and n.additional_attributes->>'statementId' = s.id::text
          and n.merchant ilike any(${patterns})))`,
    ],
    sql` and `,
  );
};

const togetherSms = (reading: AttachmentReading, window: Window, timeZone: string) => {
  const when = togetherWhen(sql`n."timestamp"`, reading, window, timeZone);
  if (reading.amount === null || reading.merchant === null || when === null) {
    return null;
  }
  const patterns = namePatterns(reading.merchant);
  return sql.join(
    [
      when,
      sql`abs(n.amount) > ${Math.ceil(reading.amount)}`,
      sql`(n.merchant ilike any(${patterns}) or n.sms_body ilike any(${patterns}))`,
    ],
    sql` and `,
  );
};

const sameDay = (reading: AttachmentReading, timeZone: string) => {
  const column = sql`s.created_at`;
  return reading.date === null ? null : sql`${localDay(column, timeZone)} = ${reading.date}::date`;
};

type Ranked = { score: number; amount: number };

const byScore = (amount: number | null) => (a: Ranked, b: Ranked) => {
  if (a.score !== b.score || amount === null) {
    return b.score - a.score;
  }
  return Math.abs(Math.abs(a.amount) - amount) - Math.abs(Math.abs(b.amount) - amount);
};

const asDate = (value: string) => new Date(`${value.replace(' ', 'T')}Z`);

const statementFilter = (
  reading: AttachmentReading,
  query: string | null,
  window: Window,
  timeZone: string,
) => {
  const parts = [inWindow(sql`s.created_at`, window, timeZone)];
  const amount = numericQuery(query) ?? (query === null ? reading.amount : null);
  if (amount !== null) {
    parts.push(amountIs(sql`s.amount`, amount));
  } else if (query !== null) {
    const pattern = `%${query.trim()}%`;
    parts.push(sql`(array_to_string(s.tags, ' ') ilike ${pattern} or s.category ilike ${pattern}
      or b.account_name ilike ${pattern} or f.name ilike ${pattern})`);
  }
  return sql.join(parts, sql` and `);
};

const smsFilter = (
  reading: AttachmentReading,
  query: string | null,
  window: Window,
  timeZone: string,
) => {
  const parts = [inWindow(sql`n."timestamp"`, window, timeZone)];
  const amount = numericQuery(query) ?? (query === null ? reading.amount : null);
  if (amount !== null) {
    parts.push(amountIs(sql`n.amount`, amount));
  } else if (query !== null) {
    const pattern = `%${query.trim()}%`;
    parts.push(
      sql`(n.merchant ilike ${pattern} or n.sms_body ilike ${pattern} or n.bank_name ilike ${pattern})`,
    );
  }
  return sql.join(parts, sql` and `);
};

export const findAttachmentMatches = instrumentedFunction(
  'findAttachmentMatches',
  async (
    db: Database,
    userId: string,
    input: { reading: AttachmentReading; query: string | null; timeZone: string; today: string },
  ): Promise<MatchResult> => {
    const query = input.query === null || input.query.trim() === '' ? null : input.query;
    const window = searchWindow(input.reading, input.today, query !== null);
    const hasAmount = input.reading.amount !== null || query !== null;
    const referenceFilter =
      input.reading.reference === null
        ? null
        : sql`exists (select 1 from sms_notifications n where n.user_id = ${userId}
            and n.reference = ${input.reading.reference}
            and n.additional_attributes->>'statementId' = s.id::text)`;
    const windowed = smsFilter(input.reading, query, window, input.timeZone);
    const smsCondition =
      input.reading.reference === null
        ? windowed
        : sql`(n.reference = ${input.reading.reference} or (${windowed}))`;
    const statementsTogether =
      query === null ? togetherStatements(userId, input.reading, window, input.timeZone) : null;
    const smsTogether = query === null ? togetherSms(input.reading, window, input.timeZone) : null;
    const [byWindow, byReference, sms, together, smsPaidTogether] = await Promise.all([
      hasAmount
        ? statementRows(
            db,
            userId,
            statementFilter(input.reading, query, window, input.timeZone),
            input.timeZone,
          )
        : Promise.resolve([]),
      referenceFilter === null
        ? Promise.resolve([])
        : statementRows(db, userId, referenceFilter, input.timeZone),
      hasAmount || input.reading.reference !== null
        ? smsRows(db, userId, smsCondition, input.timeZone)
        : Promise.resolve([]),
      statementsTogether === null
        ? Promise.resolve([])
        : statementRows(db, userId, statementsTogether, input.timeZone),
      smsTogether === null ? Promise.resolve([]) : smsRows(db, userId, smsTogether, input.timeZone),
    ]);
    const dayFilter = query === null ? sameDay(input.reading, input.timeZone) : null;
    const nothingFound = byWindow.length + byReference.length + together.length === 0;
    const sameDayRows =
      nothingFound && dayFilter !== null
        ? await statementRows(db, userId, dayFilter, input.timeZone)
        : [];
    const togetherIds = new Set([...together, ...smsPaidTogether].map((row) => row.id));
    const unique = new Map(
      [...together, ...byWindow, ...byReference, ...sameDayRows].map((row) => [row.id, row]),
    );
    const smsUnique = new Map([...smsPaidTogether, ...sms].map((row) => [row.id, row]));
    const statements = [...unique.values()]
      .map((row): StatementCandidate => {
        const scored = scoreCandidate(
          {
            day: row.day,
            time: row.local_time,
            amount: row.amount,
            text: [
              row.category,
              row.account_name,
              row.friend_name,
              row.sms_merchant,
              ...row.tags,
            ].join(' '),
            cardLast4: row.card_last4,
            reference: row.reference,
            kind: row.statement_kind,
            paidTogether: togetherIds.has(row.id),
          },
          input.reading,
        );
        return {
          id: row.id,
          statementKind: row.statement_kind,
          amount: row.amount,
          createdAt: asDate(row.created_at),
          accountName: row.account_name,
          friendName: row.friend_name,
          category: row.category,
          tags: row.tags,
          attachmentCount: row.attachment_count,
          ...scored,
        };
      })
      .toSorted(byScore(input.reading.amount));
    const smsCandidates = [...smsUnique.values()]
      .map((row): SmsCandidate => {
        const scored = scoreCandidate(
          {
            day: row.day,
            time: row.local_time,
            amount: row.amount,
            text: [row.merchant, row.bank_name, row.sms_body].join(' '),
            cardLast4: row.account_last_4,
            reference: row.reference,
            kind: null,
            paidTogether: togetherIds.has(row.id),
          },
          input.reading,
        );
        return {
          id: row.id,
          amount: row.amount,
          type: row.type,
          merchant: row.merchant,
          bankName: row.bank_name,
          accountLast4: row.account_last_4,
          createdAt: asDate(row.created_at),
          attachmentCount: row.attachment_count,
          ...scored,
        };
      })
      .toSorted(byScore(input.reading.amount));
    const best = pickSuggestion([
      ...statements.map((candidate) => ({ ...candidate, kind: 'statement' as const })),
      ...smsCandidates.map((candidate) => ({ ...candidate, kind: 'sms' as const })),
    ]);
    return {
      statements,
      sms: smsCandidates,
      suggestion: best === null ? null : { kind: best.kind, id: best.id },
    };
  },
);
