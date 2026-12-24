import { ZonedDate } from '@/components/zoned-date';
import { DATE_FORMAT, formatCurrency } from '@/lib/format';
import { getFromAccount, getToAccount } from '@/server/helpers/account';
import {
  isSelfTransfer,
  type SelfTransferStatement,
  type Statement,
  statementKindMap,
} from '@/types';

type Row = Statement | SelfTransferStatement;

const partiesOf = (statement: Row) =>
  [getFromAccount(statement), getToAccount(statement)]
    .filter((name) => name !== null && name !== '')
    .join(' → ');

const titleOf = (statement: Row) => {
  if (isSelfTransfer(statement)) {
    return statementKindMap.self_transfer;
  }
  return statement.tags.length === 0
    ? statement.category
    : `${statement.category} · ${statement.tags.join(', ')}`;
};

export const StatementSummaryCell = ({ statement }: { statement: Row }) => (
  <div className="py-1 md:hidden">
    <p className="truncate font-medium">{titleOf(statement)}</p>
    <p className="text-muted-foreground truncate text-xs">
      <ZonedDate pattern={DATE_FORMAT.date} value={statement.createdAt} />
      {partiesOf(statement) === '' ? null : ` · ${partiesOf(statement)}`}
    </p>
  </div>
);

export const StatementAmountNote = ({ statement }: { statement: Row }) => {
  if (statement.finalBalance !== undefined) {
    return (
      <span className="text-muted-foreground block text-xs tabular-nums md:hidden">
        Balance {formatCurrency(statement.finalBalance)}
      </span>
    );
  }
  if (statement.splitAmount === 0) {
    return null;
  }
  return (
    <span className="text-muted-foreground block text-xs tabular-nums md:hidden">
      Your share {formatCurrency(Number(statement.amount) - statement.splitAmount)}
    </span>
  );
};
