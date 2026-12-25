'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { type ControllerRenderProps, useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';

import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import { type FormField } from '@/components/dynamic-form/dynamic-form-fields';
import { type DialogControl } from '@/components/modal';
import MutationModal from '@/components/mutation-modal';
import { Autocomplete } from '@/components/ui/autocomplete';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebouncedCallback } from '@/hooks/use-debounced-callback';
import { formatCurrency } from '@/lib/format';
import { fdMaturityValue } from '@/lib/investment-sale';
import {
  assetClassLabels,
  assetClassTagValues,
  type AssetClassTagValue,
  type InvestmentKindValue,
  investmentKindLabels,
  investmentKindValues,
  isUnitBasedInvestment,
  normalizeInvestmentKind,
  normalizeStockMarket,
  stockMarketLabels,
  stockMarketValues,
} from '@/lib/investments';
import { api } from '@/server/react';
import { type createInvestmentSchema, type Investment, investmentFormSchema } from '@/types';

const SEARCH_DEBOUNCE_MS = 300;
const NOON_HOUR = 12;
const MAX_UNITS = 9999999999;
const UNIT_STEP = 0.00000001;
const PAISE_STEP = 0.01;

const todayAtNoon = () => {
  const today = new Date();
  today.setHours(NOON_HOUR, 0, 0, 0);
  return today;
};

const investmentKindOptions = investmentKindValues.map((kind) => ({
  label: investmentKindLabels[kind],
  value: kind,
}));

const stockMarketOptions = stockMarketValues.map((market) => ({
  label: stockMarketLabels[market],
  value: market,
}));

const requiresInstrumentCode = (kind: z.infer<typeof createInvestmentSchema>['investmentKind']) => {
  return isUnitBasedInvestment(kind);
};

type InvestmentFormInput = z.input<typeof createInvestmentSchema>;

const instrumentCodePlaceholders: Record<InvestmentKindValue, string> = {
  stocks: 'Search stock',
  mutual_funds: 'Search mutual fund (e.g. Parag Parikh)',
  crypto: 'Search crypto (e.g. bitcoin)',
  commodities: 'Search commodity (e.g. gold)',
  fd: 'Search FD issuer (e.g. SBI)',
  epfo: 'Enter EPFO account label',
  other: 'What is it called?',
};

const instrumentLabels: Record<InvestmentKindValue, string> = {
  stocks: 'Stock',
  mutual_funds: 'Fund',
  crypto: 'Coin',
  commodities: 'Commodity',
  fd: 'Bank',
  epfo: 'Account',
  other: 'Name',
};

const matchesWords = (text: string, search: string) =>
  search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.toLowerCase().includes(word));

const InstrumentCodeAutocomplete = ({
  field,
  id,
}: {
  id: string;
  field: ControllerRenderProps<InvestmentFormInput, 'instrumentCode'>;
}) => {
  const { control } = useFormContext<InvestmentFormInput>();
  const investmentKind = useWatch({ control, name: 'investmentKind' });
  const stockMarket = useWatch({ control, name: 'stockMarket' });
  const [typed, setTyped] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [chosen, setChosen] = useState<{ code: string; label: string } | null>(null);
  const debouncedSetSearchQuery = useDebouncedCallback((next: string) => {
    setSearchQuery(next.trim());
  }, SEARCH_DEBOUNCE_MS);
  const normalizedKind = normalizeInvestmentKind(investmentKind);
  const normalizedStockMarket = normalizeStockMarket(stockMarket);
  const currentValue = typeof field.value === 'string' ? field.value : '';

  const source = `${normalizedKind}|${normalizedKind === 'stocks' ? normalizedStockMarket : ''}`;
  const lastSource = useRef(source);
  const { onChange } = field;
  useEffect(() => {
    if (lastSource.current !== source) {
      lastSource.current = source;
      onChange('');
    }
  }, [source, onChange]);

  const listOnly = isUnitBasedInvestment(normalizedKind);

  const { data: pastInstruments } = api.investments.getPastInstruments.useQuery();
  const { data } = api.investments.searchInstruments.useQuery(
    {
      kind: normalizedKind,
      stockMarket: normalizedStockMarket,
      query: searchQuery,
    },
    {
      enabled: searchQuery.length >= 2,
    },
  );

  const options = useMemo(() => {
    const past = (pastInstruments ?? []).filter(
      (item) =>
        item.kind === normalizedKind &&
        (normalizedKind !== 'stocks' || item.stockMarket === normalizedStockMarket) &&
        matchesWords(`${item.name} ${item.code}`, typed),
    );
    const deduped = new Map<string, string>();
    for (const item of [...past, ...(data ?? [])]) {
      if (item.code !== '' && !deduped.has(item.code)) {
        deduped.set(item.code, `${item.name} (${item.code})`);
      }
    }
    return [...deduped.entries()].map(([value, label]) => ({
      value,
      label,
    }));
  }, [data, normalizedKind, normalizedStockMarket, pastInstruments, typed]);

  const past = pastInstruments?.find(
    (item) => item.kind === normalizedKind && item.code === currentValue,
  );
  const pastLabel = past === undefined ? undefined : `${past.name} (${past.code})`;

  let placeholder = instrumentCodePlaceholders[normalizedKind];
  if (normalizedKind === 'stocks') {
    placeholder =
      normalizedStockMarket === 'US'
        ? 'Search US stock (e.g. CSCO)'
        : 'Search Indian stock (e.g. RELIANCE)';
  }

  return (
    <Autocomplete
      allowCustom={!listOnly}
      filterOptions={false}
      id={id}
      keepOrder
      options={options}
      placeholder={placeholder}
      value={currentValue}
      valueLabel={chosen?.code === currentValue ? chosen.label : pastLabel}
      onSearchChange={(search) => {
        setTyped(search);
        debouncedSetSearchQuery(search);
      }}
      onValueChange={(nextValue) => {
        const option = options.find((item) => item.value === nextValue);
        setChosen(option === undefined ? null : { code: option.value, label: option.label });
        setTyped('');
        field.onChange(nextValue);
      }}
    />
  );
};

const isUsStock = (values: { investmentKind?: string; stockMarket?: string }) =>
  normalizeInvestmentKind(values.investmentKind) === 'stocks' &&
  normalizeStockMarket(values.stockMarket) === 'US';

const UnitsInput = ({
  field,
  id,
}: {
  field: ControllerRenderProps<InvestmentFormInput, 'units'>;
  id: string;
}) => {
  const { control } = useFormContext<InvestmentFormInput>();
  const [investmentAmount, investmentKind, stockMarket] = useWatch({
    control,
    name: ['investmentAmount', 'investmentKind', 'stockMarket'],
  });
  const units = Number(field.value);
  const total = Number(investmentAmount);
  const isUs = isUsStock({ investmentKind, stockMarket });
  return (
    <div className="grid gap-2">
      <Input
        max={MAX_UNITS}
        min={0}
        placeholder="Number of units"
        step={UNIT_STEP}
        type="number"
        {...field}
        id={id}
      />
      {units > 0 && total > 0 ? (
        <p className="text-muted-foreground text-xs">
          {formatCurrency(total / units, isUs ? 'USD' : 'INR')} per unit
        </p>
      ) : null}
    </div>
  );
};

const MaturityAmountInput = ({
  field,
  id,
}: {
  field: ControllerRenderProps<InvestmentFormInput, 'maturityAmount'>;
  id: string;
}) => {
  const { control } = useFormContext<InvestmentFormInput>();
  const [principal, rate, from, to] = useWatch({
    control,
    name: ['investmentAmount', 'annualRate', 'investmentDate', 'maturityDate'],
  });
  const expected = fdMaturityValue(Number(principal), Number(rate), from, to);
  return (
    <div className="grid gap-2">
      <Input
        max={MAX_UNITS}
        min={0}
        placeholder="What the bank pays at the end"
        step={PAISE_STEP}
        type="number"
        {...field}
        id={id}
      />
      {expected === null ? null : (
        <Button
          className="h-auto w-fit p-0 text-xs"
          type="button"
          variant="link"
          onClick={() => {
            field.onChange(expected.toFixed(2));
          }}
        >
          Use {formatCurrency(expected)}, compounded quarterly
        </Button>
      )}
    </div>
  );
};

const investmentFormFields: FormField<InvestmentFormInput>[] = [
  {
    name: 'investmentKind',
    label: 'Investment Type',
    type: 'select',
    options: investmentKindOptions,
  },
  {
    name: 'stockMarket',
    label: 'Stock Market',
    type: 'select',
    options: stockMarketOptions,
    placeholder: 'Select stock market',
    displayCondition: (values) => normalizeInvestmentKind(values.investmentKind) === 'stocks',
  },
  {
    name: 'instrumentCode',
    label: (values) => instrumentLabels[normalizeInvestmentKind(values.investmentKind)],
    type: 'custom',
    render: (field, id) => (
      <InstrumentCodeAutocomplete
        field={field as ControllerRenderProps<InvestmentFormInput, 'instrumentCode'>}
        id={id}
      />
    ),
  },
  {
    name: 'isRsu',
    label: 'Mark as RSU (excluded from portfolio totals/graph)',
    type: 'checkbox',
    displayCondition: (values) => normalizeInvestmentKind(values.investmentKind) === 'stocks',
  },
  {
    name: 'investmentDate',
    label: 'Investment Date',
    type: 'date',
  },
  {
    name: 'investmentAmount',
    label: (values) => `Amount invested (${isUsStock(values) ? 'USD, $' : 'INR, ₹'})`,
    type: 'number',
    placeholder: 'Total paid, before charges',
    min: 0,
    max: 9999999999,
    step: 0.01,
  },
  {
    name: 'purchaseFxRate',
    label: 'Purchase FX rate (₹ per $)',
    type: 'number',
    placeholder: "Bank's rate before GST, or blank for market rate",
    min: 0,
    step: 0.0001,
    displayCondition: (values) => isUsStock(values) && values.isRsu !== true,
  },
  {
    name: 'maturityDate',
    label: 'Maturity Date',
    type: 'date',
    clearable: true,
    displayCondition: (values) => normalizeInvestmentKind(values.investmentKind) === 'fd',
  },
  {
    name: 'annualRate',
    label: 'Annual Interest Rate (%)',
    type: 'number',
    placeholder: 'e.g. 7.5',
    min: 0,
    max: 100,
    step: 0.01,
    displayCondition: (values) => normalizeInvestmentKind(values.investmentKind) === 'fd',
  },
  {
    name: 'maturityAmount',
    label: 'Maturity Amount (INR, ₹)',
    type: 'custom',
    render: (field, id) => (
      <MaturityAmountInput
        field={field as ControllerRenderProps<InvestmentFormInput, 'maturityAmount'>}
        id={id}
      />
    ),
    displayCondition: (values) => normalizeInvestmentKind(values.investmentKind) === 'fd',
  },
  {
    name: 'units',
    label: (values) =>
      normalizeInvestmentKind(values.investmentKind) === 'commodities' ? 'Grams' : 'Units',
    type: 'custom',
    render: (field, id) => (
      <UnitsInput field={field as ControllerRenderProps<InvestmentFormInput, 'units'>} id={id} />
    ),
    displayCondition: (values) =>
      requiresInstrumentCode(normalizeInvestmentKind(values.investmentKind)),
  },
];

export const CreateInvestmentForm = ({
  refresh,
  prefill,
  dialog,
}: {
  refresh: () => Promise<void> | void;
  prefill?: {
    investmentKind: InvestmentKindValue;
    instrumentCode: string;
    stockMarket: (typeof stockMarketValues)[number];
    isRsu: boolean;
  };
  dialog?: DialogControl;
}) => {
  const mutation = api.investments.createInvestment.useMutation();

  return (
    <MutationModal
      button={
        dialog === undefined ? (
          <Button className="h-8" variant="outline">
            New Investment
          </Button>
        ) : undefined
      }
      defaultValues={{
        investmentKind: 'stocks',
        instrumentCode: '',
        stockMarket: 'IN',
        isRsu: false,
        investmentDate: todayAtNoon(),
        investmentAmount: '',
        maturityDate: null,
        maturityAmount: '',
        units: '',
        purchaseFxRate: '',
        annualRate: '',
        ...prefill,
      }}
      dialog={dialog}
      fields={investmentFormFields}
      mutation={mutation}
      refresh={refresh}
      schema={investmentFormSchema}
      successToast={() => 'Investment created'}
      titleText="Add Investment"
    />
  );
};

export const UpdateInvestmentForm = ({
  refresh,
  investmentId,
  initialData,
  dialog,
}: {
  refresh?: () => void;
  investmentId: string;
  initialData: Investment & {
    normalizedKind?: string;
    rsuGrant?: { units: string | null; investmentAmount: string };
  };
  dialog: DialogControl;
}) => {
  const mutation = api.investments.updateInvestment.useMutation();
  const normalizedKind = normalizeInvestmentKind(
    initialData.normalizedKind ?? initialData.investmentKind,
  );

  return (
    <MutationModal
      defaultValues={{
        investmentKind: normalizedKind,
        instrumentCode: initialData.instrumentCode ?? '',
        stockMarket: normalizeStockMarket(initialData.stockMarket),
        isRsu: initialData.isRsu,
        investmentDate: initialData.investmentDate,
        investmentAmount: initialData.rsuGrant?.investmentAmount ?? initialData.investmentAmount,
        maturityDate: initialData.maturityDate,
        maturityAmount: initialData.maturityAmount ?? '',
        units: initialData.rsuGrant?.units ?? initialData.units ?? '',
        purchaseFxRate: initialData.purchaseFxRate ?? '',
        annualRate: initialData.annualRate ?? '',
      }}
      dialog={dialog}
      fields={investmentFormFields}
      mapInput={(values) => ({
        id: investmentId,
        createInvestmentSchema: values,
      })}
      mutation={mutation}
      refresh={refresh}
      schema={investmentFormSchema}
      successToast={() => 'Investment updated'}
      titleText="Update Investment"
    />
  );
};

export const DeleteInvestmentDialog = ({
  investmentId,
  item,
  refresh,
  dialog,
}: {
  investmentId: string;
  item: string;
  refresh: () => void;
  dialog: DialogControl;
}) => {
  const mutation = api.investments.deleteInvestment.useMutation();
  return (
    <DeleteConfirmationDialog
      dialog={dialog}
      item={item}
      mutation={mutation}
      mutationInput={{ id: investmentId }}
      refresh={refresh}
    />
  );
};

const UNTAGGED_ASSET_CLASS = 'market';

const assetClassChoices = [UNTAGGED_ASSET_CLASS, ...assetClassTagValues] as const;

const assetClassSchema = z.object({
  assetClass: z.enum(assetClassChoices),
});

const assetClassFields: FormField<z.input<typeof assetClassSchema>>[] = [
  {
    name: 'assetClass',
    label: 'Asset Class',
    type: 'select',
    options: assetClassChoices.map((value) => ({
      label: assetClassLabels[value],
      value,
    })),
  },
];

export const AssetClassForm = ({
  kind,
  code,
  name,
  assetClass,
  refresh,
  dialog,
}: {
  kind: InvestmentKindValue;
  code: string;
  name: string;
  assetClass: AssetClassTagValue | null;
  refresh?: () => Promise<void> | void;
  dialog: DialogControl;
}) => {
  const mutation = api.investments.setAssetClass.useMutation();
  const selected: (typeof assetClassChoices)[number] = assetClass ?? UNTAGGED_ASSET_CLASS;

  return (
    <MutationModal
      defaultValues={{ assetClass: selected }}
      dialog={dialog}
      fields={assetClassFields}
      mapInput={(values) => ({
        kind,
        code,
        assetClass: values.assetClass === UNTAGGED_ASSET_CLASS ? null : values.assetClass,
      })}
      modalDescription={name}
      mutation={mutation}
      refresh={refresh}
      schema={assetClassSchema}
      successToast={() => 'Asset class updated'}
      titleText="Edit Asset Class"
    />
  );
};
