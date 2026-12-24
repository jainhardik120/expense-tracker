'use client';

import { useState } from 'react';

import { MoreHorizontal } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import { type RowMenuAction } from './row-context-menu';

export const RowMenuButton = ({ actions, label }: { actions: RowMenuAction[]; label: string }) => {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = actions.find((action) => action.key === activeKey);
  return (
    <div className="flex justify-end">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`Actions for ${label}`}
            className="size-8"
            size="icon"
            variant="ghost"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {actions.map(({ key, label: actionLabel, icon: Icon, destructive = false }) => (
            <DropdownMenuItem
              key={key}
              variant={destructive ? 'destructive' : 'default'}
              onSelect={() => {
                setActiveKey(key);
              }}
            >
              <Icon />
              {actionLabel}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {active?.dialog({
        open: true,
        onOpenChange: (open) => {
          if (!open) {
            setActiveKey(null);
          }
        },
      })}
    </div>
  );
};
