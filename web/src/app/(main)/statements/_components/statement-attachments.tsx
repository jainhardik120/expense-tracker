'use client';

import { useCallback, useMemo, useRef, useState } from 'react';

import Image from 'next/image';

import { ExternalLink, FileText, Trash, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { DataTable } from '@/components/data-table/data-table';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import Modal from '@/components/modal';
import { Button } from '@/components/ui/button';
import { useDataTable } from '@/hooks/use-data-table';
import { formatCurrency } from '@/lib/format';
import type { ColumnDef } from '@/lib/table';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';
import type { RouterOutput } from '@/server/routers';

type Attachment = RouterOutput['statements']['attachments']['list'][number];

const ACCEPTED = 'image/jpeg,image/png,image/webp,image/heic,application/pdf';
const BYTES_PER_KB = 1024;
const THUMBNAIL_SIZE = 48;
const BASE64_PREFIX = /^data:[^,]*,/u;

const fileUrl = (id: string) => `/api/attachments/${id}`;

const formatSize = (bytes: number) =>
  bytes < BYTES_PER_KB * BYTES_PER_KB
    ? `${String(Math.round(bytes / BYTES_PER_KB))} KB`
    : `${(bytes / BYTES_PER_KB / BYTES_PER_KB).toFixed(1)} MB`;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      resolve(String(reader.result).replace(BASE64_PREFIX, ''));
    });
    reader.addEventListener('error', () => {
      reject(reader.error ?? new Error('Could not read the file'));
    });
    reader.readAsDataURL(file);
  });

const createColumns = (onDeleted: () => void): ColumnDef<Attachment>[] => [
  {
    accessorKey: 'fileName',
    header: 'File',
    enableSorting: false,
    cell: ({ row }) => (
      <a
        className="flex items-center gap-3"
        href={fileUrl(row.original.id)}
        rel="noreferrer"
        target="_blank"
      >
        {row.original.mimeType.startsWith('image/') ? (
          <Image
            alt=""
            className="size-12 rounded-sm object-cover object-top"
            height={THUMBNAIL_SIZE}
            src={fileUrl(row.original.id)}
            unoptimized
            width={THUMBNAIL_SIZE}
          />
        ) : (
          <FileText className="text-muted-foreground size-12 p-2" />
        )}
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{row.original.fileName}</span>
          <span className="text-muted-foreground text-xs">{formatSize(row.original.size)}</span>
        </span>
      </a>
    ),
  },
  {
    accessorKey: 'reading',
    header: 'Read amount',
    enableSorting: false,
    meta: { align: 'right' },
    cell: ({ row }) => (
      <span className="tabular-nums">
        {row.original.reading?.amount === null || row.original.reading === null
          ? '-'
          : formatCurrency(row.original.reading.amount)}
      </span>
    ),
  },
  {
    accessorKey: 'actions',
    header: '',
    enableSorting: false,
    cell: ({ row }) => <AttachmentActions attachment={row.original} onDeleted={onDeleted} />,
  },
];

const AttachmentActions = ({
  attachment,
  onDeleted,
}: {
  attachment: Attachment;
  onDeleted: () => void;
}) => {
  const remove = api.statements.attachments.remove.useMutation();
  return (
    <div className="flex justify-end gap-1">
      <Button aria-label="Open" asChild size="icon" variant="ghost">
        <a href={fileUrl(attachment.id)} rel="noreferrer" target="_blank">
          <ExternalLink />
        </a>
      </Button>
      <DeleteConfirmationDialog
        mutation={remove}
        mutationInput={{ id: attachment.id }}
        refresh={onDeleted}
      >
        <Button aria-label="Delete" size="icon" variant="ghost">
          <Trash />
        </Button>
      </DeleteConfirmationDialog>
    </div>
  );
};

const AttachmentList = ({ statementId }: { statementId: string }) => {
  const input = useRef<HTMLInputElement>(null);
  const utils = api.useUtils();
  const { data = [], isLoading } = api.statements.attachments.list.useQuery({ statementId });
  const create = api.statements.attachments.create.useMutation();
  const refresh = useCallback(
    () => utils.statements.attachments.list.invalidate({ statementId }),
    [utils, statementId],
  );
  const columns = useMemo(() => createColumns(() => void refresh()), [refresh]);
  const { table } = useDataTable({ data, columns, pageCount: -1 });

  const upload = async (files: FileList | null) => {
    for (const file of files ?? []) {
      try {
        await create.mutateAsync({
          statementId,
          fileName: file.name,
          mimeType: file.type as 'image/jpeg',
          data: await toBase64(file),
        });
      } catch (error) {
        toast.error(errorMessage(error));
      }
    }
    await refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      {!isLoading && data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No files attached yet.</p>
      ) : (
        <DataTable
          background={false}
          enablePagination={false}
          getItemValue={(item) => item.id}
          showBorder={false}
          table={table}
        />
      )}
      <input
        ref={input}
        accept={ACCEPTED}
        className="hidden"
        multiple
        type="file"
        onChange={(event) => {
          void upload(event.target.files);
          event.target.value = '';
        }}
      />
      <Button
        className="self-start"
        disabled={create.isPending}
        variant="outline"
        onClick={() => input.current?.click()}
      >
        <Upload />
        {create.isPending ? 'Uploading…' : 'Attach a file'}
      </Button>
    </div>
  );
};

export const StatementAttachmentsDialog = ({
  statementId,
  trigger,
}: {
  statementId: string;
  trigger: React.ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <Modal
      className="sm:max-w-xl"
      description="Receipts, invoices and screenshots for this transaction."
      open={open}
      setOpen={setOpen}
      title="Attachments"
      trigger={trigger}
    >
      {open ? <AttachmentList statementId={statementId} /> : null}
    </Modal>
  );
};
