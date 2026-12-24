'use client';

import { useState } from 'react';

import { format } from 'date-fns';
import * as Papa from 'papaparse';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { CsvRow } from '@/server/helpers/csv-import';
import { api } from '@/server/react';
import type { RouterOutput } from '@/server/routers';

type ValidationResult = RouterOutput['bulkImport']['validateCsv'];

const DEFAULT_DATE_FORMAT = 'dd/MM/yyyy';
const MAX_ERROR_DISPLAY = 10;

const dateFormats = [
  { value: 'yyyy-MM-dd', label: 'YYYY-MM-DD (e.g., 2024-03-15)' },
  { value: 'dd/MM/yyyy', label: 'DD/MM/YYYY (e.g., 15/03/2024)' },
  { value: 'MM/dd/yyyy', label: 'MM/DD/YYYY (e.g., 03/15/2024)' },
  { value: 'dd-MM-yyyy', label: 'DD-MM-YYYY (e.g., 15-03-2024)' },
  { value: 'MM-dd-yyyy', label: 'MM-DD-YYYY (e.g., 03-15-2024)' },
];

const SAMPLE_DATE = new Date('2024-03-15T00:00:00');

const sampleCsv = (dateFormat: string) => {
  const date = format(SAMPLE_DATE, dateFormat);
  return [
    'amount,category,date,statementKind,accountName,friendName,tag',
    `100.50,Food,${date},expense,Cash,,groceries`,
    `50.00,Transport,${date},friend_transaction,Bank,John,travel`,
  ].join('\n');
};

const parseRows = (csv: string): CsvRow[] =>
  Papa.parse<Partial<Record<string, string>>>(csv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim(),
  }).data.map((row) => ({
    amount: row.amount ?? '',
    category: row.category ?? '',
    date: row.date ?? '',
    statementKind: row.statementKind ?? 'expense',
    accountName: row.accountName,
    friendName: row.friendName,
    tag: row.tag,
  }));

const statementCount = (count: number) => `${count} statement${count === 1 ? '' : 's'}`;

const ImportProblems = ({ result }: { result: ValidationResult }) => {
  if (result.invalid.length === 0) {
    return (
      <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
        All {statementCount(result.valid)} can be imported.
      </p>
    );
  }
  const hidden = result.invalid.length - MAX_ERROR_DISPLAY;
  return (
    <div className="space-y-2 text-sm" role="alert">
      <p className="text-destructive font-medium">
        Fix {result.invalid.length} of {result.invalid.length + result.valid} rows, then check
        again.
      </p>
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {result.invalid.slice(0, MAX_ERROR_DISPLAY).map((problem) => (
          <li key={problem.row}>
            <span className="font-medium">Row {problem.row}:</span> {problem.errors.join('. ')}
          </li>
        ))}
      </ul>
      {hidden > 0 ? <p className="text-muted-foreground">And {hidden} more.</p> : null}
    </div>
  );
};

export const BulkImportDialog = ({ onImportSuccess }: { onImportSuccess: () => void }) => {
  const [open, setOpen] = useState(false);
  const [csvData, setCsvData] = useState<string>('');
  const [dateFormat, setDateFormat] = useState<string>(DEFAULT_DATE_FORMAT);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);

  const validateMutation = api.bulkImport.validateCsv.useMutation();
  const importMutation = api.bulkImport.importStatements.useMutation();

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file === undefined) {
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      setCsvData(text);
      setValidationResult(null);
    };
    reader.readAsText(file);
  };

  const isReady =
    validationResult !== null &&
    validationResult.invalid.length === 0 &&
    validationResult.valid > 0;

  const checkRows = () => {
    const rows = parseRows(csvData);
    if (rows.length === 0) {
      toast.error('There are no rows below the header line');
      return;
    }
    validateMutation.mutate(
      { rows, dateFormat },
      {
        onSuccess: setValidationResult,
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  };

  const importRows = () => {
    importMutation.mutate(
      { rows: parseRows(csvData), dateFormat },
      {
        onSuccess: (result) => {
          toast.success(`Imported ${statementCount(result.imported)}`);
          setOpen(false);
          setCsvData('');
          setValidationResult(null);
          onImportSuccess();
        },
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  };

  const isBusy = validateMutation.isPending || importMutation.isPending;
  const buttonLabel = () => {
    if (validateMutation.isPending) {
      return 'Checking…';
    }
    if (importMutation.isPending) {
      return 'Importing…';
    }
    return isReady ? `Import ${statementCount(validationResult.valid)}` : 'Check rows';
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-8" variant="outline">
          Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bulk Import Statements</DialogTitle>
          <DialogDescription>
            Upload or paste CSV data to import multiple statements at once
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-x-auto">
          <div className="space-y-2">
            <Label htmlFor="csv-date-format">Date Format</Label>
            <Select
              value={dateFormat}
              onValueChange={(value) => {
                setDateFormat(value);
                setValidationResult(null);
              }}
            >
              <SelectTrigger id="csv-date-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dateFormats.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="csv-file">Upload CSV File</Label>
            <Input accept=".csv" id="csv-file" type="file" onChange={handleFileUpload} />
          </div>

          <div className="text-muted-foreground text-center text-sm">OR</div>

          <div className="space-y-2">
            <Label htmlFor="csv-text">Paste CSV Data</Label>
            <Textarea
              className="h-50 overflow-y-auto font-mono text-xs"
              id="csv-text"
              placeholder={sampleCsv(dateFormat)}
              value={csvData}
              onChange={(e) => {
                setCsvData(e.target.value);
                setValidationResult(null);
              }}
            />
          </div>

          <details className="text-muted-foreground space-y-2 text-sm">
            <summary className="cursor-pointer font-medium">What the columns mean</summary>
            <ul className="list-inside list-disc space-y-1">
              <li>
                <strong>Required columns:</strong> amount, category, date, statementKind
              </li>
              <li>
                <strong>Optional columns:</strong> accountName, friendName, tag
              </li>
              <li>
                <strong>statementKind values:</strong> expense, outside_transaction,
                friend_transaction
              </li>
              <li>
                <strong>expense:</strong> requires EITHER accountName OR friendName (not both)
              </li>
              <li>
                <strong>friend_transaction:</strong> requires BOTH accountName AND friendName
              </li>
              <li>
                <strong>outside_transaction:</strong> requires accountName, friendName must be empty
              </li>
              <li>Account and friend names must match existing records (case-insensitive)</li>
              <li>Only one tag per statement is supported</li>
              <li>An expense must be above 0. Record a refund as an outside_transaction.</li>
            </ul>
          </details>

          {validationResult === null ? null : <ImportProblems result={validationResult} />}

          <Button
            className="w-full"
            disabled={csvData.trim().length === 0 || isBusy}
            onClick={isReady ? importRows : checkRows}
          >
            {buttonLabel()}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
