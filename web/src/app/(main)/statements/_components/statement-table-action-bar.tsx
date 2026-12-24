import { useRouter } from 'next/navigation';

import { Trash } from 'lucide-react';

import {
  DataTableActionBar,
  DataTableActionBarAction,
  DataTableActionBarSelection,
} from '@/components/data-table/data-table-action-bar';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import { Separator } from '@/components/ui/separator';
import type { Table } from '@/lib/table';
import { api } from '@/server/react';
import { isSelfTransfer, type SelfTransferStatement, type Statement } from '@/types';

import { BulkStatementTagDialog } from './bulk-statement-tag-dialog';
import { BulkStatementSplitsDialog } from './statement-splits';

const StatementTableActionBar = ({
  table,
}: {
  table: Table<Statement | SelfTransferStatement>;
}) => {
  const router = useRouter();
  const deleteMutation = api.statements.deleteBulkStatements.useMutation();
  const selected = table.getFilteredSelectedRowModel().rows.map((row) => row.original);
  const count = `${selected.length} statement${selected.length === 1 ? '' : 's'}`;
  return (
    <DataTableActionBar table={table} visible={selected.length > 0}>
      <DataTableActionBarSelection table={table} />
      <Separator
        className="hidden data-[orientation=vertical]:h-5 sm:block"
        orientation="vertical"
      />
      <div className="flex items-center gap-1.5">
        <BulkStatementSplitsDialog selectedRows={selected} />
        <BulkStatementTagDialog selectedRows={selected} />
        <DeleteConfirmationDialog
          description="Their splits and links are deleted too. This cannot be undone."
          item={count}
          mutation={deleteMutation}
          mutationInput={{
            statementIds: selected.filter((row) => !isSelfTransfer(row)).map((row) => row.id),
            selfTransferIds: selected.filter(isSelfTransfer).map((row) => row.id),
          }}
          refresh={() => {
            table.toggleAllRowsSelected(false);
            router.refresh();
          }}
          successToast={() => `Deleted ${count}`}
        >
          <DataTableActionBarAction>
            <Trash />
            Delete
          </DataTableActionBarAction>
        </DeleteConfirmationDialog>
      </div>
    </DataTableActionBar>
  );
};

export default StatementTableActionBar;
