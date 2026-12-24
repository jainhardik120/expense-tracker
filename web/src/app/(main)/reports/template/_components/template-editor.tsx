'use client';

import { useEffect, useRef, useState } from 'react';

import dynamic from 'next/dynamic';

import { Check, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useDebouncedCallback } from '@/hooks/use-debounced-callback';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';
import type { ReportInput } from '@/server/reports/report-input';

import type { ReportBranding, ReportTemplate } from '@helix-hq/pdf-report';

import { useSpanQueryState } from '../../_components/report-span';

const SAVE_DEBOUNCE_MS = 1200;

const loading = () => <p className="text-muted-foreground p-6 text-sm">Loading editor…</p>;
const Provider = dynamic(
  async () => (await import('@helix-hq/pdf-report/editor')).ReportTemplateProvider,
  { ssr: false, loading },
);
const CodeField = dynamic(
  async () => (await import('@helix-hq/pdf-report/editor')).ReportCodeField,
  { ssr: false, loading },
);
const OutputSchemaField = dynamic(
  async () => (await import('@helix-hq/pdf-report/editor')).ReportOutputSchemaField,
  { ssr: false, loading },
);
const LayoutField = dynamic(
  async () => (await import('@helix-hq/pdf-report/editor')).ReportLayoutField,
  { ssr: false, loading },
);
const Preview = dynamic(async () => (await import('@helix-hq/pdf-report/editor')).ReportPreview, {
  ssr: false,
  loading,
});

const TABS = [
  { id: 'code', label: 'Code', hint: 'Turns your statements into the values below.' },
  { id: 'output', label: 'Output', hint: 'What the code returns. The layout binds to this.' },
  { id: 'layout', label: 'Layout', hint: 'Where those values are drawn on the page.' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export const TemplateEditor = ({
  template,
  isDefault,
  boundaries,
  initialInput,
  branding,
  initialFrom,
  initialTo,
}: {
  template: ReportTemplate;
  isDefault: boolean;
  boundaries: { id: string; label: string }[];
  initialInput: ReportInput;
  branding: ReportBranding;
  initialFrom: string;
  initialTo: string;
}) => {
  const [tab, setTab] = useState<TabId>('code');
  const [draft, setDraft] = useState(template);
  const [error, setError] = useState<string | null>(null);
  const mutation = api.reports.saveTemplate.useMutation();

  const [span, setSpan] = useSpanQueryState(
    boundaries.map((boundary) => boundary.id),
    { from: initialFrom, to: initialTo },
  );
  const { from, to } = span;

  const previewInput = api.reports.getReportInput.useQuery(
    { fromBoundaryId: from, toBoundaryId: to },
    { initialData: from === initialFrom && to === initialTo ? initialInput : undefined },
  );

  const savedRef = useRef(JSON.stringify(template));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const persist = useDebouncedCallback(async (value: ReportTemplate) => {
    const serialized = JSON.stringify(value);
    if (serialized === savedRef.current) {
      return;
    }
    setSaveState('saving');
    try {
      await mutation.mutateAsync({
        inputSchema: value.inputSchema,
        code: value.code,
        outputSchema: value.outputSchema,
        spec: value.spec,
      });
      savedRef.current = serialized;
      setSaveState('saved');
    } catch (err) {
      setSaveState('error');
      toast.error(errorMessage(err));
    }
  }, SAVE_DEBOUNCE_MS);

  useEffect(() => {
    if (error !== null) {
      return;
    }
    persist(draft);
  }, [draft, error, persist]);

  const active = TABS.find((entry) => entry.id === tab) ?? TABS[0];

  return (
    <Provider theme="light" value={template} onChange={setDraft} onError={setError}>
      <div className="flex h-[calc(100vh-8rem)] flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold">Report template</h1>
            <p className="text-muted-foreground text-sm">
              {isDefault
                ? 'You are editing the starting template. Saving makes it yours.'
                : 'Your saved template. The code decides what every number means.'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {error !== null && <span className="text-destructive text-sm">{error}</span>}
            <span className="text-muted-foreground flex items-center gap-1.5 text-sm">
              {saveState === 'saving' && 'Saving…'}
              {saveState === 'saved' && (
                <>
                  <Check className="size-3.5" />
                  Saved
                </>
              )}
              {saveState === 'error' && <span className="text-destructive">Not saved</span>}
            </span>
            <Button
              disabled={previewInput.isFetching}
              variant="outline"
              onClick={() => {
                void previewInput.refetch();
              }}
            >
              <RefreshCw
                className={`mr-2 size-4 ${previewInput.isFetching ? 'animate-spin' : ''}`}
              />
              Refresh
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
          <span className="text-muted-foreground text-xs">Preview against</span>
          <Select
            value={from}
            onValueChange={(value) => {
              setSpan({ from: value, to });
            }}
          >
            <SelectTrigger aria-label="Preview from" className="h-8 w-[150px]" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {boundaries.slice(0, -1).map((boundary) => (
                <SelectItem key={boundary.id} value={boundary.id}>
                  {boundary.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs">to</span>
          <Select
            value={to}
            onValueChange={(value) => {
              setSpan({ from, to: value });
            }}
          >
            <SelectTrigger aria-label="Preview to" className="h-8 w-[150px]" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {boundaries.slice(1).map((boundary) => (
                <SelectItem key={boundary.id} value={boundary.id}>
                  {boundary.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs">
            {previewInput.isFetching ? 'Loading your statements…' : 'Your real statements'}
          </span>
        </div>

        <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-2">
          <div className="bg-background flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border">
            <div className="flex h-10 shrink-0 items-center gap-1 border-b px-1">
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  className={
                    entry.id === tab
                      ? 'bg-muted text-foreground rounded px-3 py-1 text-xs font-medium'
                      : 'text-muted-foreground hover:text-foreground rounded px-3 py-1 text-xs'
                  }
                  type="button"
                  onClick={() => {
                    setTab(entry.id);
                  }}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="text-muted-foreground shrink-0 border-b px-3 py-1.5 text-xs">
              {active.hint}
            </p>
            <div className="min-h-0 flex-1">
              {tab === 'code' && <CodeField />}
              {tab === 'output' && <OutputSchemaField />}
              {tab === 'layout' && <LayoutField />}
            </div>
          </div>

          <div className="bg-background flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border">
            <div className="flex h-10 shrink-0 items-center border-b px-3">
              <span className="text-muted-foreground text-xs font-medium tracking-[0.16em] uppercase">
                Preview
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <Preview
                branding={branding}
                input={previewInput.data}
                parseError={error}
                renderMode="client"
              />
            </div>
          </div>
        </div>
      </div>
    </Provider>
  );
};
