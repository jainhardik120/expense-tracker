import { randomUUID } from 'node:crypto';

import { fromZonedTime } from 'date-fns-tz';
import { and, eq, inArray } from 'drizzle-orm';

import { atomic, type Queue } from '@/db/atomic';
import { insertAll } from '@/db/insert-all';
import {
  selfTransferStatements,
  smsNotifications,
  statementImportLinks,
  statementImports,
  statements,
} from '@/db/schema';
import { withZonedDatePart } from '@/lib/date-part';
import { type Database } from '@/lib/db';
import { instrumentedFunction } from '@/lib/instrumentation';
import { assertOwnsAccountsAndFriends } from '@/server/helpers/account';
import { EXPENSE_AMOUNT_MESSAGE } from '@/types';

import {
  type AddKind,
  getImportReview,
  type ReviewLedgerRow,
  type ReviewSuggestion,
} from './review';

const PAISE = 100;

export const ISSUER_NAMES: Record<string, string> = {
  icici: 'ICICI',
  yes: 'YES BANK',
  indusind: 'IndusInd',
  sbi: 'SBI Card',
  axis: 'Axis Bank',
  axis_account: 'Axis Bank account',
  icici_account: 'ICICI Bank account',
  pnb_account: 'PNB account',
  idfc: 'IDFC FIRST Bank',
  sheet: 'Spreadsheet',
};

export type ApplyDecision = {
  id: string;
  mode: 'new' | 'fold';
  statementKind: AddKind;
  category: string;
  tags: string[];
  counterpartyAccountId: string | null;
};

export type ApplyResult = {
  added: number;
  adjusted: number;
  redated: number;
};

const paise = (value: number) => Math.round(value * PAISE);
const signed = (amount: number, direction: 'debit' | 'credit') =>
  direction === 'debit' ? -amount : amount;

const localMidnight = (date: string, timeZone: string) =>
  fromZonedTime(`${date}T00:00:00`, timeZone);

type Addition = Extract<ReviewSuggestion, { type: 'add' | 'add_difference' }>;

const insertAddition = (
  db: Database,
  queue: Queue,
  userId: string,
  accountId: string,
  addition: Addition,
  decision: ApplyDecision,
  createdAt: Date,
) => {
  if (decision.statementKind === 'self_transfer') {
    if (decision.counterpartyAccountId === null || decision.counterpartyAccountId === accountId) {
      throw new Error(`Pick the other account for "${addition.description}"`);
    }
    const incoming = addition.direction === 'credit';
    const id = randomUUID();
    queue(
      db.insert(selfTransferStatements).values({
        id,
        userId,
        fromAccountId: incoming ? decision.counterpartyAccountId : accountId,
        toAccountId: incoming ? accountId : decision.counterpartyAccountId,
        amount: addition.amount.toFixed(2),
        createdAt,
      }),
    );
    return { selfTransferId: id, statementId: null };
  }
  if (decision.statementKind === 'expense' && addition.direction === 'credit') {
    throw new Error(`"${addition.description}" is money received. ${EXPENSE_AMOUNT_MESSAGE}`);
  }
  const category = decision.category.trim();
  if (category === '') {
    throw new Error(`Give "${addition.description}" a category`);
  }
  const value =
    decision.statementKind === 'expense'
      ? -signed(addition.amount, addition.direction)
      : signed(addition.amount, addition.direction);
  const id = randomUUID();
  queue(
    db.insert(statements).values({
      id,
      userId,
      accountId,
      amount: value.toFixed(2),
      category,
      tags: decision.tags,
      statementKind: decision.statementKind,
      createdAt,
    }),
  );
  return { statementId: id, selfTransferId: null };
};

const updateLedgerAmount = async (
  db: Database,
  queue: Queue,
  userId: string,
  row: ReviewLedgerRow,
  deltaPaise: number,
) => {
  const next = paise(signed(row.amount, row.direction)) + deltaPaise;
  if (next === 0 || Math.sign(next) !== Math.sign(signed(row.amount, row.direction))) {
    throw new Error(`"${row.label}" on ${row.date} cannot absorb that change`);
  }
  const magnitude = Math.abs(next) / PAISE;
  if (row.source === 'self_transfer') {
    const current = (
      await db
        .select({ amount: selfTransferStatements.amount })
        .from(selfTransferStatements)
        .where(
          and(eq(selfTransferStatements.id, row.id), eq(selfTransferStatements.userId, userId)),
        )
    ).at(0);
    if (current === undefined || paise(Number(current.amount)) !== paise(row.amount)) {
      throw new Error('A transfer changed while you were reviewing — reload and try again');
    }
    queue(
      db
        .update(selfTransferStatements)
        .set({ amount: magnitude.toFixed(2) })
        .where(eq(selfTransferStatements.id, row.id)),
    );
    return;
  }
  const current = (
    await db
      .select({ amount: statements.amount, taxableAmount: statements.taxableAmount })
      .from(statements)
      .where(and(eq(statements.id, row.id), eq(statements.userId, userId)))
  ).at(0);
  if (current === undefined || paise(Math.abs(Number(current.amount))) !== paise(row.amount)) {
    throw new Error('A statement changed while you were reviewing — reload and try again');
  }
  const stored = row.kind === 'expense' ? -next / PAISE : next / PAISE;
  let { taxableAmount } = current;
  if (taxableAmount !== null) {
    if (paise(Number(taxableAmount)) === paise(Number(current.amount))) {
      taxableAmount = stored.toFixed(2);
    } else if (stored <= 0 || Number(taxableAmount) > stored) {
      taxableAmount = null;
    }
  }
  queue(
    db
      .update(statements)
      .set({ amount: stored.toFixed(2), taxableAmount })
      .where(eq(statements.id, row.id)),
  );
};

const localDate = (date: string) => {
  const parts = date.split('-').map(Number);
  return new Date(parts.at(0) ?? 0, (parts.at(1) ?? 1) - 1, parts.at(2) ?? 1);
};

const redateLedger = async (
  db: Database,
  queue: Queue,
  userId: string,
  row: ReviewLedgerRow,
  date: string,
  timeZone: string,
) => {
  const table = row.source === 'self_transfer' ? selfTransferStatements : statements;
  const current = (
    await db
      .select({ createdAt: table.createdAt })
      .from(table)
      .where(and(eq(table.id, row.id), eq(table.userId, userId)))
  ).at(0);
  if (current === undefined) {
    throw new Error(`"${row.label}" no longer exists — reload and try again`);
  }
  const picked = localDate(date);
  queue(
    db
      .update(table)
      .set({ createdAt: withZonedDatePart(current.createdAt, picked, timeZone) })
      .where(eq(table.id, row.id)),
  );
};

const linkFor = (key: string) =>
  key.startsWith('t:')
    ? { statementId: null, selfTransferId: key.slice(2) }
    : { statementId: key.slice(2), selfTransferId: null };

export const applyImport = instrumentedFunction(
  'applyImport',
  async (
    db: Database,
    userId: string,
    importId: string,
    decisions: ApplyDecision[],
    timeZone: string,
    finish: boolean,
  ): Promise<ApplyResult> => {
    const review = await getImportReview(db, userId, importId, timeZone);
    if (review.import.status !== 'review') {
      throw new Error('This statement has already been handled');
    }
    if (!finish && decisions.length === 0) {
      throw new Error('Select at least one change to apply');
    }
    if (finish && review.blockedBy !== null) {
      throw new Error(
        `Apply the earlier statements for this account first, starting with ${review.blockedBy.periodStart} to ${review.blockedBy.periodEnd}, so rows are not counted twice`,
      );
    }
    const suggestionById = new Map(
      review.suggestions.map((suggestion) => [suggestion.id, suggestion]),
    );
    const accepted = decisions.map((decision) => {
      const suggestion = suggestionById.get(decision.id);
      if (suggestion === undefined) {
        throw new Error('The statement or your ledger changed since you opened it — reload');
      }
      return { decision, suggestion };
    });
    await assertOwnsAccountsAndFriends(db, userId, {
      accountIds: accepted.map(({ decision }) => decision.counterpartyAccountId),
    });

    const { accountId } = review.import;
    const { ledger } = review;
    const smsIds = accepted.flatMap(({ suggestion }) =>
      suggestion.type === 'add' && suggestion.smsId !== null ? [suggestion.smsId] : [],
    );

    return atomic(db, userId, async (queue) => {
      const smsTimes = new Map(
        smsIds.length === 0
          ? []
          : (
              await db
                .select({ id: smsNotifications.id, createdAt: smsNotifications.createdAt })
                .from(smsNotifications)
                .where(
                  and(
                    eq(smsNotifications.userId, userId),
                    eq(smsNotifications.status, 'pending'),
                    inArray(smsNotifications.id, smsIds),
                  ),
                )
            ).map((row) => [row.id, row.createdAt]),
      );

      const links = new Map<
        string,
        { statementId: string | null; selfTransferId: string | null }
      >();
      for (const group of review.groups) {
        for (const key of group.ledger) {
          links.set(key, linkFor(key));
        }
      }

      const deltas = new Map<string, number>();
      let added = 0;
      let redated = 0;
      for (const { decision, suggestion } of accepted) {
        if (suggestion.type === 'adjust') {
          const row = ledger[suggestion.ledger];
          if (row === undefined) {
            continue;
          }
          deltas.set(
            row.key,
            (deltas.get(row.key) ?? 0) +
              paise(signed(suggestion.to, row.direction)) -
              paise(signed(suggestion.from, row.direction)),
          );
          continue;
        }
        if (suggestion.type === 'redate') {
          const row = ledger[suggestion.ledger];
          if (row !== undefined) {
            await redateLedger(db, queue, userId, row, suggestion.to, timeZone);
            links.set(row.key, linkFor(row.key));
            redated += 1;
          }
          continue;
        }
        if (suggestion.type === 'not_on_statement') {
          continue;
        }
        if (decision.mode === 'fold' && suggestion.foldInto !== null) {
          deltas.set(
            suggestion.foldInto,
            (deltas.get(suggestion.foldInto) ?? 0) +
              paise(signed(suggestion.amount, suggestion.direction)),
          );
          links.set(suggestion.foldInto, linkFor(suggestion.foldInto));
          continue;
        }
        const smsTime = suggestion.smsId === null ? undefined : smsTimes.get(suggestion.smsId);
        const createdAt =
          smsTime === undefined
            ? localMidnight(suggestion.date, timeZone)
            : withZonedDatePart(smsTime, localDate(suggestion.date), timeZone);
        const created = insertAddition(
          db,
          queue,
          userId,
          accountId,
          suggestion,
          decision,
          createdAt,
        );
        const id = created.statementId ?? created.selfTransferId;
        links.set(randomUUID(), created);
        if (smsTime !== undefined && suggestion.smsId !== null) {
          queue(
            db
              .update(smsNotifications)
              .set({ status: 'inserted', additionalAttributes: { statementId: id } })
              .where(eq(smsNotifications.id, suggestion.smsId)),
          );
        }
        added += 1;
      }

      for (const [key, delta] of deltas) {
        const row = ledger[key];
        if (row === undefined || delta === 0) {
          continue;
        }
        await updateLedgerAmount(db, queue, userId, row, delta);
        links.set(key, linkFor(key));
      }

      const result = {
        added,
        adjusted: [...deltas.values()].filter((delta) => delta !== 0).length,
        redated,
      };
      if (!finish) {
        return () => result;
      }

      insertAll(
        db,
        statementImportLinks,
        [...links.values()].map((link) => ({ importId, ...link })),
      ).forEach((insert) => {
        queue(insert);
      });

      queue(
        db
          .update(statementImports)
          .set({
            status: 'applied',
            appliedAt: new Date(),
            outcome: {
              matches: review.groups.map((group) => ({ rows: group.rows, ledger: group.ledger })),
              ...result,
            },
          })
          .where(eq(statementImports.id, importId)),
      );

      return () => result;
    });
  },
);
