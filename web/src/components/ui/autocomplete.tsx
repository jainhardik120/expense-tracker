'use client';

import * as React from 'react';

import { Check, ChevronsUpDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface AutocompleteOption {
  value: string;
  label: string;
}

type AutocompleteProps = {
  options: AutocompleteOption[];
  value: string;
  onValueChange: (value: string) => void;
  keepOrder?: boolean;
  allowCustom?: boolean;
  filterOptions?: boolean;
  valueLabel?: string;
  onSearchChange?: (search: string) => void;
} & React.ComponentProps<'input'>;

const emptyHint = (search: string) =>
  search === '' ? 'Type to search.' : `Nothing found for "${search}".`;

const Autocomplete = ({
  options,
  value = '',
  onValueChange,
  keepOrder = false,
  allowCustom = true,
  filterOptions = true,
  valueLabel,
  onSearchChange,
  placeholder = 'Select or type...',
  disabled = false,
  className,
  id,
}: AutocompleteProps) => {
  const [open, setOpen] = React.useState(false);
  const [searchValue, setSearchValue] = React.useState('');
  const [internalValue, setInternalValue] = React.useState(value);
  const [syncedValue, setSyncedValue] = React.useState(value);
  const inputRef = React.useRef<HTMLInputElement>(null);

  if (syncedValue !== value) {
    setSyncedValue(value);
    setInternalValue(value);
  }

  const filteredOptions = React.useMemo(() => {
    const ordered = keepOrder
      ? options
      : options.toSorted((a, b) => a.label.localeCompare(b.label));
    if (searchValue === '' || !filterOptions) {
      return ordered;
    }

    return ordered.filter(
      (option) =>
        option.label.toLowerCase().includes(searchValue.toLowerCase()) ||
        option.value.toLowerCase().includes(searchValue.toLowerCase()),
    );
  }, [filterOptions, keepOrder, options, searchValue]);

  const displayLabel = React.useMemo(() => {
    const option = options.find((opt) => opt.value === internalValue);
    return option?.label ?? valueLabel ?? internalValue;
  }, [internalValue, options, valueLabel]);

  const handleSelect = (selectedValue: string) => {
    const clears = allowCustom && searchValue === '' && selectedValue === internalValue;
    const newValue = clears ? '' : selectedValue;
    setInternalValue(newValue);
    onValueChange(newValue);
    setOpen(false);
    setSearchValue('');
  };

  const handleSearchChange = (search: string) => {
    setSearchValue(search);
    onSearchChange?.(search);
    if (!allowCustom) {
      return;
    }
    setInternalValue(search);
    onValueChange(search);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (allowCustom && e.key === 'Enter' && searchValue !== '') {
      setInternalValue(searchValue);
      onValueChange(searchValue);
      setOpen(false);
      setSearchValue('');
    }
  };

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 0);
    } else {
      setSearchValue('');
    }
  };

  const handleButtonClick = () => {
    setOpen(true);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          aria-expanded={open}
          className={cn(
            'w-full justify-between font-normal',
            internalValue === '' && 'text-muted-foreground',
            className,
          )}
          disabled={disabled}
          id={id}
          role="combobox"
          variant="outline"
          onClick={handleButtonClick}
        >
          <span className="w-0 flex-1 truncate text-left">
            {internalValue === '' ? placeholder : displayLabel}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) p-0"
        onWheel={(e) => {
          e.stopPropagation();
        }}
      >
        <Command shouldFilter={false} onKeyDown={handleKeyDown}>
          <CommandInput
            ref={inputRef}
            placeholder={placeholder}
            value={searchValue}
            onValueChange={handleSearchChange}
          />
          <CommandList className="max-h-full">
            <CommandEmpty>
              {searchValue !== '' && allowCustom ? (
                <>Press Enter to use &quot;{searchValue}&quot;</>
              ) : null}
              {allowCustom ? null : emptyHint(searchValue)}
            </CommandEmpty>
            {filteredOptions.length > 0 && (
              <CommandGroup className="max-h-[18.75rem] overflow-x-hidden overflow-y-auto">
                {filteredOptions.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    onSelect={() => {
                      handleSelect(option.value);
                    }}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        internalValue === option.value ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    {option.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

export { Autocomplete };
