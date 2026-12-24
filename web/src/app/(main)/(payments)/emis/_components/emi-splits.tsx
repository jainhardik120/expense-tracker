'use client';

import { useState } from 'react';

import { toast } from 'sonner';
import { type z } from 'zod';

import DynamicForm from '@/components/dynamic-form/dynamic-form';
import { type FormField } from '@/components/dynamic-form/dynamic-form-fields';
import { SplitRow } from '@/components/split-row';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { formatPercent } from '@/lib/format';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';
import { createEmiSplitSchema, type Emi, PERCENTAGE_DIVISOR } from '@/types';

const PERCENTAGE_DECIMALS = 2;

const createEmiSplitFields = (
  friends: Array<{ id: string; name: string }>,
): FormField<z.infer<typeof createEmiSplitSchema>>[] => [
  {
    name: 'percentage',
    label: 'Percentage',
    type: 'number',
    placeholder: '0',
  },
  {
    name: 'friendId',
    label: 'Friend',
    type: 'select',
    placeholder: 'Select Friend',
    options: friends.map((friend) => ({
      label: friend.name,
      value: friend.id,
    })),
  },
];

export const EmiSplitsDialog = ({
  emiId,
  emiData,
  trigger,
}: {
  emiId: string;
  emiData: Emi;
  trigger: React.ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const { data: friends = [] } = api.friends.getFriends.useQuery(undefined, { enabled: open });
  const { data: splits = [], refetch } = api.emis.getEmiSplits.useQuery(
    {
      emiId: emiId,
    },
    {
      enabled: open,
    },
  );

  const addSplitMutation = api.emis.createEmiSplit.useMutation();
  const updateSplitMutation = api.emis.updateEmiSplit.useMutation();
  const deleteSplitMutation = api.emis.deleteEmiSplit.useMutation();

  const handleAddSplit = async (values: z.infer<typeof createEmiSplitSchema>) => {
    try {
      await addSplitMutation.mutateAsync({
        emiId: emiId,
        friendId: values.friendId,
        percentage: values.percentage,
      });
      await refetch();
      toast.success('Split added successfully');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleUpdateSplit = async (
    splitIndex: number,
    values: z.infer<typeof createEmiSplitSchema>,
  ) => {
    try {
      await updateSplitMutation.mutateAsync({
        emiId: emiId,
        splitIndex: splitIndex,
        friendId: values.friendId,
        percentage: values.percentage,
      });
      await refetch();
      toast.success('Split updated successfully');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleDeleteSplit = async (splitIndex: number) => {
    try {
      await deleteSplitMutation.mutateAsync({
        emiId: emiId,
        splitIndex: splitIndex,
      });
      await refetch();
      toast.success('Split deleted successfully');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const totalPercentage = splits.reduce((sum, split) => {
    return sum + parseFloat(split.percentage);
  }, 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>EMI Splits</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">EMI Name: {emiData.name}</p>
            <p className="text-muted-foreground text-sm">
              Total Allocated: {formatPercent(totalPercentage)}
            </p>
            <p className="text-muted-foreground text-sm">
              Remaining: {formatPercent(PERCENTAGE_DIVISOR - totalPercentage, PERCENTAGE_DECIMALS)}
            </p>
          </div>

          {splits.length > 0 && (
            <div className="divide-y">
              <h4 className="pb-2 text-sm font-medium">Existing Splits</h4>
              {splits.map((split, index) => {
                const friend = friends.find((f) => f.id === split.friendId);
                const splitKey = `split-${split.friendId}-${split.percentage}-${String(index)}`;
                return (
                  <SplitRow
                    key={splitKey}
                    friendName={friend?.name ?? 'Unknown Friend'}
                    onDelete={() => handleDeleteSplit(index)}
                  >
                    <DynamicForm
                      className="grid-cols-2 items-end"
                      defaultValues={{
                        percentage: split.percentage,
                        friendId: split.friendId,
                      }}
                      fields={createEmiSplitFields(friends)}
                      schema={createEmiSplitSchema}
                      showSubmitButton
                      submitButtonDisabled={updateSplitMutation.isPending}
                      submitButtonText="Update"
                      onSubmit={async (values) => {
                        await handleUpdateSplit(index, values);
                      }}
                    />
                  </SplitRow>
                );
              })}
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-sm font-medium">Add New Split</h4>
            <DynamicForm
              className="grid-cols-2 items-end"
              defaultValues={{
                percentage: '0',
                friendId: friends[0]?.id ?? '',
              }}
              fields={createEmiSplitFields(friends)}
              schema={createEmiSplitSchema}
              showSubmitButton
              submitButtonDisabled={addSplitMutation.isPending || friends.length === 0}
              submitButtonText="Add Split"
              onSubmit={async (values) => {
                await handleAddSplit(values);
              }}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
