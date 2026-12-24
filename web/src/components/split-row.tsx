'use client';

import { type ReactNode, useState } from 'react';

import { Trash } from 'lucide-react';

import { Button } from '@/components/ui/button';

export const SplitRow = ({
  friendName,
  onDelete,
  children,
}: {
  friendName: string;
  onDelete: () => Promise<unknown>;
  children: ReactNode;
}) => {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setDeleting(true);
    await onDelete();
    setDeleting(false);
    setConfirming(false);
  };
  return (
    <div className="space-y-2 py-3">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {confirming ? `Delete ${friendName}'s split?` : friendName}
        </span>
        {confirming ? (
          <div className="flex gap-2">
            <Button
              disabled={deleting}
              size="sm"
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep
            </Button>
            <Button
              disabled={deleting}
              size="sm"
              type="button"
              variant="destructive"
              onClick={() => {
                void remove();
              }}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </div>
        ) : (
          <Button
            aria-label={`Delete ${friendName}'s split`}
            className="size-8"
            size="icon"
            type="button"
            variant="ghost"
            onClick={() => {
              setConfirming(true);
            }}
          >
            <Trash className="size-4" />
          </Button>
        )}
      </div>
      {children}
    </div>
  );
};
