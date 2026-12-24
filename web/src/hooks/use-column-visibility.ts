import * as React from 'react';

import { useIsHydrated } from '@/hooks/use-is-hydrated';

import type { ColumnVisibilityState, Updater } from '@tanstack/react-table';

const STORAGE_PREFIX = 'expense-tracker.columns.';

const readStored = (key: string | undefined): ColumnVisibilityState => {
  if (key === undefined || typeof window === 'undefined') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_PREFIX + key) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
      ),
    );
  } catch {
    return {};
  }
};

const writeStored = (key: string | undefined, value: ColumnVisibilityState) => {
  if (key === undefined) {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    return;
  }
};

export const useColumnVisibility = (
  initial: ColumnVisibilityState | undefined,
  storageKey: string | undefined,
) => {
  const hydrated = useIsHydrated();
  const [chosen, setChosen] = React.useState<ColumnVisibilityState>(() => readStored(storageKey));
  const [defaults] = React.useState<ColumnVisibilityState>(initial ?? {});
  const visibility = React.useMemo(
    () => (hydrated ? { ...defaults, ...chosen } : defaults),
    [hydrated, defaults, chosen],
  );
  const onChange = React.useCallback(
    (updaterOrValue: Updater<ColumnVisibilityState>) => {
      const next =
        typeof updaterOrValue === 'function' ? updaterOrValue(visibility) : updaterOrValue;
      setChosen(next);
      writeStored(storageKey, next);
    },
    [visibility, storageKey],
  );
  return [visibility, onChange] as const;
};
