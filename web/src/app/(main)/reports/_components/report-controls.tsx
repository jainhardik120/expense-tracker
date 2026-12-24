'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useZonedFormat } from '@/hooks/use-zoned-format';
import { BEGINNING_LABEL, DATE_FORMAT, isBeginningOfTime } from '@/lib/format';
import { errorMessage } from '@/lib/utils';
import { api } from '@/server/react';

import { buildReportPdf } from './build-report';

export type Boundary = { id: string; boundaryDate: Date };

type BoundaryOption = { id: string; label: string };

export const useBoundaryOptions = (boundaries: Boundary[]): BoundaryOption[] => {
  const zoned = useZonedFormat();
  return boundaries.map((boundary) => ({
    id: boundary.id,
    label: isBeginningOfTime(boundary.boundaryDate)
      ? BEGINNING_LABEL
      : zoned(boundary.boundaryDate, DATE_FORMAT.date),
  }));
};

export const useReportDownload = (successMessage?: string) => {
  const [pending, setPending] = useState(false);
  const utils = api.useUtils();
  const download = async (fromBoundaryId: string, toBoundaryId: string) => {
    setPending(true);
    try {
      const source = await utils.reports.getReport.fetch({ fromBoundaryId, toBoundaryId });
      const url = URL.createObjectURL(await buildReportPdf(source));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'money-report.pdf';
      link.click();
      URL.revokeObjectURL(url);
      if (successMessage !== undefined) {
        toast(successMessage);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  };
  return { pending, download };
};

export const BoundarySelect = ({
  id,
  value,
  options,
  placeholder,
  triggerClassName,
  onChange,
}: {
  id: string;
  value: string;
  options: BoundaryOption[];
  placeholder: string;
  triggerClassName?: string;
  onChange: (value: string) => void;
}) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger className={triggerClassName} id={id}>
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option.id} value={option.id}>
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
