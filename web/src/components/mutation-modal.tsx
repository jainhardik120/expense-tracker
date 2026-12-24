'use client';

import { useState } from 'react';

import { type FieldValues } from 'react-hook-form';
import { toast } from 'sonner';

import DynamicForm, { type DynamicFormProps } from '@/components/dynamic-form/dynamic-form';
import { errorMessage } from '@/lib/utils';

import Modal, { type DialogControl } from './modal';

type Mutation<Input, Result> = {
  mutateAsync: (values: Input) => Promise<Result>;
  isPending: boolean;
};

type MutationProps<Output, MutationInput, MutationResult> =
  | { mutation: Mutation<NoInfer<Output>, MutationResult>; mapInput?: never }
  | {
      mutation: Mutation<MutationInput, MutationResult>;
      mapInput: (values: NoInfer<Output>) => MutationInput;
    };

type ToastWithAction = {
  message: string;
  action: { label: string; onClick: () => void };
};

const showToast = (content: string | ToastWithAction) => {
  if (typeof content === 'string') {
    toast(content);
  } else {
    toast(content.message, { action: content.action });
  }
};

type Props<
  Input extends FieldValues,
  Output extends FieldValues,
  MutationInput,
  MutationResult,
> = Omit<DynamicFormProps<Input, Output>, 'showSubmitButton'> &
  MutationProps<Output, MutationInput, MutationResult> & {
    button?: React.ReactNode;
    dialog?: DialogControl;
    titleText?: string;
    refresh?: (values: MutationResult) => Promise<void> | void;
    successToast: (mutationResult: MutationResult) => string | ToastWithAction;
    customDescription?: React.ReactNode;
    modalDescription?: React.ReactNode;
    modalClassName?: string;
  };

const submit = <Output, MutationInput, MutationResult>(
  props: MutationProps<Output, MutationInput, MutationResult>,
  values: Output,
) =>
  props.mapInput === undefined
    ? props.mutation.mutateAsync(values)
    : props.mutation.mutateAsync(props.mapInput(values));

const MutationForm = <T extends FieldValues, U extends FieldValues, MutationInput, MutationResult>(
  props: Props<T, U, MutationInput, MutationResult> & { close: () => void },
) => {
  const [saved, setSaved] = useState(false);
  const onSubmit = async (values: U) => {
    let result: MutationResult;
    try {
      result = await submit(props, values);
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    }
    setSaved(true);
    showToast(props.successToast(result));
    props.close();
    try {
      await props.refresh?.(result);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <DynamicForm
      {...props}
      showSubmitButton
      submitButtonDisabled={saved || props.submitButtonDisabled}
      submittingText={props.submittingText ?? 'Saving…'}
      onSubmit={onSubmit}
    />
  );
};

const MutationModal = <T extends FieldValues, U extends FieldValues, MutationInput, MutationResult>(
  props: Props<T, U, MutationInput, MutationResult>,
) => {
  const [localOpen, setLocalOpen] = useState(false);
  const open = props.dialog?.open ?? localOpen;
  const setOpen = props.dialog?.onOpenChange ?? setLocalOpen;
  return (
    <Modal
      className={props.modalClassName}
      description={props.modalDescription}
      open={open}
      setOpen={setOpen}
      title={props.titleText}
      trigger={props.button}
    >
      {props.customDescription}
      <MutationForm
        {...props}
        close={() => {
          setOpen(false);
        }}
      />
    </Modal>
  );
};

export default MutationModal;
