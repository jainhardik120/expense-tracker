import { useState } from 'react';

import { format, parse } from 'date-fns';
import { Calendar as CalendarIcon, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const DATE_FORMAT = 'dd-MM-yyyy';

const toText = (date: Date | null) => (date === null ? '' : format(date, DATE_FORMAT));

const DateInput = (props: {
  id?: string;
  'aria-label'?: string;
  date: Date | null;
  onChange: (date: Date) => void;
  onClear?: () => void;
}) => {
  const canClear = props.onClear !== undefined && props.date !== null;
  const [open, setOpen] = useState(false);
  const dateText = toText(props.date);
  const [dateString, setDateString] = useState(dateText);
  const [syncedText, setSyncedText] = useState(dateText);

  if (syncedText !== dateText) {
    setSyncedText(dateText);
    setDateString(dateText);
  }

  const clear = () => {
    setDateString('');
    props.onClear?.();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDateString(e.target.value);
    const parsed = parse(e.target.value, DATE_FORMAT, new Date());
    if (!isNaN(parsed.getTime()) && RegExp(/^\d{2}-\d{2}-\d{4}$/).test(e.target.value)) {
      props.onChange(parsed);
    }
  };

  const handleInputBlur = () => {
    if (dateString.trim() === '' && props.onClear !== undefined) {
      clear();
      return;
    }
    const parsed = parse(dateString, DATE_FORMAT, new Date());
    if (!isNaN(parsed.getTime()) && RegExp(/^\d{2}-\d{2}-\d{4}$/).test(dateString)) {
      props.onChange(parsed);
    } else {
      setDateString(toText(props.date));
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative min-w-44">
        <PopoverTrigger asChild>
          <div className="pointer-events-none absolute inset-0" />
        </PopoverTrigger>
        <Input
          aria-label={props['aria-label']}
          className={canClear ? 'w-full pr-16' : 'w-full pr-10'}
          id={props.id}
          placeholder="dd-mm-yyyy"
          type="text"
          value={dateString}
          onBlur={handleInputBlur}
          onChange={handleInputChange}
        />
        {canClear ? (
          <Button
            aria-label="Clear date"
            className="absolute top-1/2 right-9 size-6 -translate-y-1/2 p-0"
            type="button"
            variant="ghost"
            onClick={clear}
          >
            <X className="h-4 w-4" />
          </Button>
        ) : null}
        <Button
          aria-label="Open calendar"
          className="absolute top-1/2 right-2 size-6 -translate-y-1/2 p-0"
          type="button"
          variant="ghost"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(!open);
          }}
        >
          <CalendarIcon className="h-4 w-4" />
        </Button>
      </div>
      <PopoverContent
        align="start"
        className="w-auto overflow-hidden p-0"
        onFocusOutside={(event) => {
          event.preventDefault();
        }}
      >
        <Calendar
          captionLayout="dropdown"
          defaultMonth={props.date ?? undefined}
          mode="single"
          selected={props.date ?? undefined}
          onSelect={(changedDate) => {
            if (changedDate !== undefined) {
              props.onChange(changedDate);
              setDateString(format(changedDate, DATE_FORMAT));
            }
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export default DateInput;
