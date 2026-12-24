'use client';

import { startOfDay } from 'date-fns';
import { type FieldValues, useFormContext, useWatch } from 'react-hook-form';
import { type z } from 'zod';

import { type FormField } from '@/components/dynamic-form/dynamic-form-fields';
import { type DialogControl } from '@/components/modal';
import MutationModal from '@/components/mutation-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatPercent, formatSignedCurrency } from '@/lib/format';
import { unitsText } from '@/lib/investment-holding';
import { previewSale, type SalePosition, todaySaleValue } from '@/lib/investment-sale';
import { api } from '@/server/react';
import { closeInvestmentSchema, type SaleCurrency, sellUnitsSchema } from '@/types';

import { getSignedValueTone } from './signed-value-tone';

const MAX_AMOUNT = 9999999999;
const PAISE_STEP = 0.01;
const UNIT_STEP = 0.00000001;

export type SaleTarget = {
  id: string;
  name: string;
  boughtOn: string;
  boughtAt: Date;
  position: SalePosition;
};

const currencyOptions = [
  { label: 'US dollars ($)', value: 'USD' },
  { label: 'Rupees (₹)', value: 'INR' },
];

const isDollarStock = (target: SaleTarget) => target.position.currency === 'USD';

const amountLabel = (currency: SaleCurrency | undefined) =>
  currency === 'USD' ? 'Sale value (USD, $)' : 'Sale value (INR, ₹)';

const notBeforePurchase = (target: SaleTarget) => ({
  check: (soldAt: Date) => startOfDay(soldAt) >= startOfDay(target.boughtAt),
  message: `This was bought on ${target.boughtOn}, so it cannot be sold before then`,
});

const SaleValueInput = ({
  name,
  id,
  position,
}: {
  name: 'amount' | 'closedAmount';
  id: string;
  position: SalePosition;
}) => {
  const { control, register, setValue } = useFormContext<FieldValues>();
  const [typed, typedUnits, currency] = useWatch({
    control,
    name: [name, 'units', 'currency'],
  }) as [string, string | undefined, SaleCurrency];
  const units = typedUnits === undefined ? null : Number(typedUnits);
  const suggestion = todaySaleValue(position, { units, currency });
  const preview = previewSale(position, { amount: Number(typed), units, currency });
  const oddGap = preview?.oddGapPercent ?? null;
  return (
    <div className="grid gap-2">
      <Input id={id} max={MAX_AMOUNT} min={0} step={PAISE_STEP} type="number" {...register(name)} />
      {suggestion === null ? null : (
        <Button
          className="h-auto w-fit p-0 text-xs"
          type="button"
          variant="link"
          onClick={() => {
            setValue(name, suggestion.toFixed(2), { shouldDirty: true, shouldValidate: true });
          }}
        >
          Use today’s value, {formatCurrency(suggestion, currency)}
        </Button>
      )}
      {preview === null ? null : (
        <p className="text-xs">
          <span className={getSignedValueTone(preview.profit)}>
            {formatSignedCurrency(preview.profit, position.currency)}
            {preview.profitPercent === null ? '' : ` (${formatPercent(preview.profitPercent)})`}
          </span>{' '}
          {preview.profit < 0 ? 'loss' : 'profit'}
          {position.currency === 'USD'
            ? ` · about ${formatCurrency(preview.valueInr)} at today’s rate`
            : ''}
        </p>
      )}
      {oddGap === null ? null : (
        <p className="text-xs text-amber-600 dark:text-amber-500" role="alert">
          This is {formatPercent(Math.abs(oddGap), 0)} {oddGap < 0 ? 'below' : 'above'} today’s
          value. Check the amount
          {position.currency === 'USD' ? ' and the currency' : ''}.
        </p>
      )}
    </div>
  );
};

const currencyField = {
  name: 'currency' as const,
  label: 'Sale value is in',
  type: 'select',
  options: currencyOptions,
};

const sellFields = (target: SaleTarget): FormField<z.input<typeof sellUnitsSchema>>[] => [
  {
    name: 'units',
    label: `Units sold (of ${target.position.units})`,
    type: 'number',
    min: 0,
    max: target.position.units,
    step: UNIT_STEP,
  },
  { name: 'soldAt', label: 'Sold on', type: 'datetime' },
  ...(isDollarStock(target) ? [currencyField] : []),
  {
    name: 'amount',
    label: (values) => amountLabel(values.currency),
    type: 'custom',
    render: (_field, id) => <SaleValueInput id={id} name="amount" position={target.position} />,
  },
];

const closeFields = (target: SaleTarget): FormField<z.input<typeof closeInvestmentSchema>>[] => [
  { name: 'closedAt', label: 'Closed on', type: 'datetime' },
  ...(isDollarStock(target) ? [currencyField] : []),
  {
    name: 'closedAmount',
    label: (values) => amountLabel(values.currency),
    type: 'custom',
    render: (_field, id) => (
      <SaleValueInput id={id} name="closedAmount" position={target.position} />
    ),
  },
];

type SaleFormProps = {
  target: SaleTarget;
  refresh: () => void;
  onLinkPayment: (investmentId: string) => void;
  dialog: DialogControl;
};

export const SellUnitsForm = ({ target, refresh, onLinkPayment, dialog }: SaleFormProps) => {
  const mutation = api.investments.sellUnits.useMutation();
  const { check, message } = notBeforePurchase(target);
  return (
    <MutationModal
      defaultValues={{
        units: '',
        soldAt: new Date(),
        amount: '',
        currency: target.position.currency,
      }}
      dialog={dialog}
      fields={sellFields(target)}
      mapInput={(values) => ({ id: target.id, ...values })}
      modalDescription={`Bought ${target.boughtOn}. Enter the full value before bank charges.`}
      mutation={mutation}
      refresh={refresh}
      schema={sellUnitsSchema
        .refine((values) => Number(values.units) <= target.position.units, {
          path: ['units'],
          message: `You hold ${unitsText(target.position.units)}`,
        })
        .refine((values) => check(values.soldAt), { path: ['soldAt'], message })}
      successToast={({ soldInvestmentId, unitsSold, unitsLeft }) => ({
        message: `Sold ${unitsText(unitsSold)}, ${unitsLeft} left`,
        action: {
          label: 'Link payment',
          onClick: () => {
            onLinkPayment(soldInvestmentId);
          },
        },
      })}
      titleText={`Sell ${target.name}`}
    />
  );
};

export const CloseInvestmentForm = ({ target, refresh, onLinkPayment, dialog }: SaleFormProps) => {
  const mutation = api.investments.closeInvestment.useMutation();
  const { check, message } = notBeforePurchase(target);
  const { units } = target.position;
  const what = units > 0 ? `${unitsText(units)}, bought` : 'Bought';
  return (
    <MutationModal
      defaultValues={{
        closedAt: new Date(),
        closedAmount: '',
        currency: target.position.currency,
      }}
      dialog={dialog}
      fields={closeFields(target)}
      mapInput={(values) => ({ id: target.id, ...values })}
      modalDescription={`${what} ${target.boughtOn}. Enter the full value before bank charges.`}
      mutation={mutation}
      refresh={refresh}
      schema={closeInvestmentSchema.refine((values) => check(values.closedAt), {
        path: ['closedAt'],
        message,
      })}
      successToast={() => ({
        message: `Closed ${target.name}`,
        action: {
          label: 'Link payment',
          onClick: () => {
            onLinkPayment(target.id);
          },
        },
      })}
      titleText={`Close ${target.name}`}
    />
  );
};
