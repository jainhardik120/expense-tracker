'use client';

import { startTransition, useOptimistic } from 'react';

import { useRouter } from 'next/navigation';

import { useQueryStates } from 'nuqs';
import { toast } from 'sonner';

import { useZonedFormat } from '@/hooks/use-zoned-format';
import { DATE_FORMAT } from '@/lib/format';
import { movedItem, timeBetween } from '@/lib/statement-order';
import type { Row } from '@/lib/table';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';
import {
  isSelfTransfer,
  type SelfTransferStatement,
  type Statement,
  statementParser,
} from '@/types';

type Entry = Statement | SelfTransferStatement;

export const useStatementEdits = (statements: Entry[]) => {
  const [shownItems, showItems] = useOptimistic<Entry[], Entry[]>(statements, (_, next) => next);
  const [searchParams] = useQueryStates(statementParser);
  const router = useRouter();
  const updateStatement = api.statements.updateStatement.useMutation();
  const updateSelfTransferStatement = api.statements.updateSelfTransferStatement.useMutation();

  const zoned = useZonedFormat();
  const [currentSort] = searchParams.sort;
  const canReorder =
    searchParams.sort.length === 0 || (currentSort.id === 'date' && currentSort.desc);

  const saveStatement = async (save: () => Promise<unknown>, message: string) => {
    try {
      await save();
      toast.success(message);
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const onCellSave = (statement: Statement, patch: Partial<Statement>) => {
    startTransition(async () => {
      await saveStatement(
        () =>
          updateStatement.mutateAsync({
            id: statement.id,
            amount: statement.amount,
            category: statement.category,
            tags: statement.tags,
            statementKind: statement.statementKind,
            accountId: statement.accountId ?? undefined,
            friendId: statement.friendId ?? undefined,
            createdAt: statement.createdAt,
            ...patch,
          }),
        'Statement updated',
      );
    });
  };

  const onReorder = (rows: Row<Statement | SelfTransferStatement>[]) => {
    const items = rows.map((row) => row.original);
    const moved = movedItem(statements, items);
    if (moved === null) {
      return;
    }
    const createdAt = timeBetween(
      moved.index === 0 ? undefined : items[moved.index - 1].createdAt,
      items.at(moved.index + 1)?.createdAt,
    );
    if (createdAt === null) {
      toast.error('The rows above and below have the same time. Change the time in Edit instead.');
      return;
    }
    startTransition(async () => {
      showItems(items);
      const { item } = moved;
      await saveStatement(
        () =>
          isSelfTransfer(item)
            ? updateSelfTransferStatement.mutateAsync({ ...item, createdAt })
            : updateStatement.mutateAsync({
                ...item,
                createdAt,
                accountId: item.accountId ?? undefined,
                friendId: item.friendId ?? undefined,
              }),
        `Moved to ${zoned(createdAt, DATE_FORMAT.dateTime)}`,
      );
    });
  };

  return { items: shownItems, canReorder, onCellSave, onReorder };
};
