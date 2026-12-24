'use client';

import { type z } from 'zod';

import { type FormField } from '@/components/dynamic-form/dynamic-form-fields';
import MutationModal from '@/components/mutation-modal';
import { Button } from '@/components/ui/button';
import { api } from '@/server/react';
import { type Account, createAccountSchema } from '@/types';

const fields: FormField<z.infer<typeof createAccountSchema>>[] = [
  {
    name: 'accountName',
    label: 'Account Name',
    type: 'input',
  },
  {
    name: 'startingBalance',
    label: 'Starting Balance',
    type: 'number',
    placeholder: '0',
  },
];

export const CreateAccountForm = ({ refresh }: { refresh?: () => void }) => {
  const mutation = api.accounts.createAccount.useMutation();
  return (
    <MutationModal
      button={
        <Button size="sm" variant="outline">
          New Account
        </Button>
      }
      defaultValues={{
        startingBalance: '',
        accountName: '',
      }}
      fields={fields}
      mutation={mutation}
      refresh={refresh}
      schema={createAccountSchema}
      successToast={() => 'Account created'}
      titleText="Create Account"
    />
  );
};

export const UpdateAccountForm = ({
  refresh,
  accountId,
  initialData,
  trigger,
}: {
  refresh?: () => void;
  accountId: string;
  initialData: Account;
  trigger: React.ReactNode;
}) => {
  const mutation = api.accounts.updateAccount.useMutation();
  return (
    <MutationModal
      button={trigger}
      defaultValues={initialData}
      fields={fields}
      mapInput={(values) => ({
        id: accountId,
        createAccountSchema: values,
      })}
      mutation={mutation}
      refresh={refresh}
      schema={createAccountSchema}
      successToast={() => 'Account updated'}
      titleText="Update Account"
    />
  );
};
