'use client';

import { type ReactNode, useState } from 'react';

import { toast } from 'sonner';

import Modal from '@/components/modal';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';

const BY_DATE = 'date';

const DESCRIPTIONS = {
  statement:
    'Pick a year when a payment belongs to a different budget than its date, such as last year’s bill paid late. Your balances and dates stay as they are.',
  emi: 'Every instalment, paid or still to come, counts in the year you pick. Payments you link later follow it too.',
};

export const BudgetYearDialog = ({
  kind,
  id,
  name,
  budgetYearId,
  trigger,
  onSaved,
}: {
  kind: 'statement' | 'emi';
  id: string;
  name: string;
  budgetYearId: string | null;
  trigger: ReactNode;
  onSaved: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const { data: years } = api.budget.getYears.useQuery(undefined, { enabled: open });
  const mutation = api.budget.assignYear.useMutation();

  const save = async (value: string) => {
    try {
      await mutation.mutateAsync({ kind, id, budgetYearId: value === BY_DATE ? null : value });
      toast.success('Budget year saved');
      setOpen(false);
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <Modal
      className="sm:max-w-md"
      description={DESCRIPTIONS[kind]}
      open={open}
      setOpen={setOpen}
      title={`Budget year · ${name}`}
      trigger={trigger}
    >
      {years === undefined ? (
        <p className="text-muted-foreground text-sm">Loading budget years...</p>
      ) : (
        <Select
          defaultValue={budgetYearId ?? BY_DATE}
          disabled={mutation.isPending}
          onValueChange={(value) => {
            void save(value);
          }}
        >
          <SelectTrigger aria-label="Budget year" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={BY_DATE}>Go by the date</SelectItem>
            {years.map((year) => (
              <SelectItem key={year.id} value={year.id}>
                {year.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Modal>
  );
};

export const AssignedBudgetYear = ({ budgetYearId }: { budgetYearId: string }) => {
  const { data: years } = api.budget.getYears.useQuery();
  const year = years?.find((candidate) => candidate.id === budgetYearId);
  return year === undefined ? null : (
    <p className="text-muted-foreground text-xs">Counts in {year.name} budget</p>
  );
};
