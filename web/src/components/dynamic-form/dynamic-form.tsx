'use client';

import {
  type SyntheticEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  useForm,
  useWatch,
  type UseFormReturn,
  type FieldValues,
  type DefaultValues,
  type SubmitHandler,
} from 'react-hook-form';

import {
  type FormField,
  isFieldVisible,
  RenderFormInput,
  RenderLabelAfter,
} from '@/components/dynamic-form/dynamic-form-fields';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
  FormField as FormFieldPrimitive,
} from '@/components/ui/form';
import { cn } from '@/lib/utils';

import type * as z4 from 'zod/v4/core';

export type DynamicFormProps<Input extends FieldValues, Output extends FieldValues> = {
  schema: z4.$ZodType<Output, Input>;
  onSubmit?: (values: Output) => Promise<void> | void;
  defaultValues: DefaultValues<Input>;
  fields: Array<FormField<Input>>;
  submitButtonText?: string;
  submitButtonDisabled?: boolean;
  submittingText?: string;
  FormFooter?: ({ form }: { form: UseFormReturn<Input, unknown, Output> }) => ReactNode;
  showSubmitButton?: boolean;
  ref?: Ref<UseFormReturn<Input, unknown, Output>>;
  className?: string;
  submissionError?: string;
};

const DynamicForm = <T extends FieldValues, U extends FieldValues>({
  schema,
  onSubmit,
  defaultValues,
  fields,
  submitButtonText,
  submitButtonDisabled,
  submittingText = 'Please wait…',
  FormFooter,
  showSubmitButton,
  ref,
  className,
}: DynamicFormProps<T, U>) => {
  const form = useForm<T, unknown, U>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  useImperativeHandle(ref, () => form, [form]);
  const prevDefaultValuesRef = useRef<string>('');

  useEffect(() => {
    const serializedValues = JSON.stringify(defaultValues);
    if (prevDefaultValuesRef.current !== serializedValues) {
      prevDefaultValuesRef.current = serializedValues;
      form.reset({ ...defaultValues }, { keepDirtyValues: true, keepErrors: true });
    }
  }, [defaultValues, form]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const runSubmit = async (event: SyntheticEvent<HTMLFormElement>, submit: SubmitHandler<U>) => {
    if (submittingRef.current) {
      event.preventDefault();
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await form.handleSubmit(submit)(event);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };
  const values = useWatch({ control: form.control }) as T;

  useEffect(() => {
    const onScreen = new Set(
      fields.filter((field) => isFieldVisible(field, values)).map((field) => field.name),
    );
    for (const field of fields) {
      if (
        field.valueWhenHidden === undefined ||
        onScreen.has(field.name) ||
        isFieldVisible(field, values)
      ) {
        continue;
      }
      const current = form.getValues(field.name);
      if (JSON.stringify(current) !== JSON.stringify(field.valueWhenHidden)) {
        form.setValue(field.name, field.valueWhenHidden, { shouldDirty: true });
      }
    }
  }, [fields, values, form]);

  const formId = useId();
  return (
    <Form {...form}>
      <form
        className={cn('grid gap-4')}
        onSubmit={
          onSubmit === undefined
            ? undefined
            : (event) => {
                void runSubmit(event, onSubmit);
              }
        }
      >
        <div className={cn('grid gap-4 p-1', className)}>
          {fields.map((declared) => {
            if (!isFieldVisible(declared, values)) {
              return null;
            }
            const label =
              typeof declared.label === 'function' ? declared.label(values) : declared.label;
            const field = { ...declared, label };
            return (
              <FormFieldPrimitive
                key={field.name}
                control={form.control}
                name={field.name}
                render={({ field: formField }) => (
                  <FormItem
                    className={cn(
                      `${field.type === RenderLabelAfter ? 'flex flex-row' : 'min-w-0'}`,
                    )}
                  >
                    {field.type !== RenderLabelAfter &&
                      (typeof label === 'string' ? (
                        <FormLabel htmlFor={`${formId}-${field.name}`}>{label}</FormLabel>
                      ) : (
                        label
                      ))}
                    <FormControl>
                      <RenderFormInput
                        field={formField}
                        formField={field}
                        id={`${formId}-${field.name}`}
                        type={field.type}
                      />
                    </FormControl>
                    {field.type === RenderLabelAfter &&
                      (typeof label === 'string' ? (
                        <FormLabel htmlFor={`${formId}-${field.name}`}>{label}</FormLabel>
                      ) : (
                        label
                      ))}
                    {field.description !== undefined && (
                      <FormDescription>{field.description}</FormDescription>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            );
          })}
        </div>

        {showSubmitButton === true && (
          <div className="group-data-[vaul-drawer-direction=bottom]/drawer-content:bg-background grid px-1 group-data-[vaul-drawer-direction=bottom]/drawer-content:sticky group-data-[vaul-drawer-direction=bottom]/drawer-content:bottom-0 group-data-[vaul-drawer-direction=bottom]/drawer-content:z-10 group-data-[vaul-drawer-direction=bottom]/drawer-content:pt-2">
            <Button disabled={submitting || submitButtonDisabled === true} type="submit">
              {submitting ? submittingText : (submitButtonText ?? 'Submit')}
            </Button>
          </div>
        )}
        {FormFooter === undefined ? null : (
          <div className="mx-1 grid gap-4">
            <FormFooter form={form} />
          </div>
        )}
      </form>
    </Form>
  );
};

export default DynamicForm;
