import * as React from 'react';

import { flexRender, type RowData } from '@tanstack/react-table';
import { getDefaultColumnSizingColumnDef } from '@tanstack/react-table/static-functions';

import {
  DataTableCellSelectionStatus,
  hasCellSelectionSummary,
} from '@/components/data-table/data-table-cell-selection-status';
import { DataTablePagination } from '@/components/data-table/data-table-pagination';
import { Sortable, SortableContent, SortableItem, SortableOverlay } from '@/components/ui/sortable';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useCellRangeSelection } from '@/hooks/use-cell-range-selection';
import { getCommonPinningStyles } from '@/lib/data-table';
import type { Cell, Column, Row, Table as TanstackTable } from '@/lib/table';
import { cn } from '@/lib/utils';

import { RowContextMenu, type RowMenuAction } from './row-context-menu';

const alignmentClass = <TData extends RowData, TValue>(column: Column<TData, TValue>) =>
  column.columnDef.meta?.align === 'right' ? 'text-right tabular-nums' : undefined;

const widthStyle = <TData extends RowData, TValue>(
  column: Column<TData, TValue>,
  layout: 'auto' | 'fixed',
): React.CSSProperties => {
  if (layout === 'auto') {
    return {};
  }
  return column.columnDef.size === getDefaultColumnSizingColumnDef().size
    ? { width: undefined }
    : { width: column.columnDef.size };
};

type DataTableProps<TData extends RowData> = React.ComponentProps<'div'> & {
  table: TanstackTable<TData>;
  actionBar?: React.ReactNode;
  onValueChange?: (items: Row<TData>[]) => void;
  getItemValue: (item: TData) => string;
  enablePagination?: boolean;
  showBorder?: boolean;
  background?: boolean;
  onRowClick?: (item: TData) => void;
  enableSelection?: boolean;
  layout?: 'auto' | 'fixed';
  fill?: boolean;
  enableCellSelection?: boolean;
  getRowClassName?: (item: TData) => string | undefined;
  rowMenu?: (row: TData) => RowMenuAction[];
  emptyText?: React.ReactNode;
};

const CellContent = <TData extends RowData, TValue>({ cell }: { cell: Cell<TData, TValue> }) => {
  const render = cell.column.columnDef.cell;
  return typeof render === 'function'
    ? (render as (context: unknown) => React.ReactNode)(cell.getContext())
    : flexRender(render, cell.getContext());
};

const SortableContentIf = ({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactElement;
}) => (enabled ? <SortableContent asChild>{children}</SortableContent> : children);

const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, [role="checkbox"]';

export const DataTable = <TData extends RowData>({
  table,
  actionBar,
  children,
  className,
  onValueChange,
  getItemValue,
  enablePagination = true,
  showBorder = true,
  background = true,
  onRowClick,
  enableSelection = true,
  layout = 'auto',
  fill = false,
  enableCellSelection = false,
  getRowClassName,
  rowMenu,
  emptyText = 'No results.',
  ...props
}: DataTableProps<TData>) => {
  const { rows } = table.getRowModel();
  const sortable = onValueChange !== undefined;
  const hasRows = rows.length > 0;
  const showPagination = enablePagination && (hasRows || table.state.pagination.pageIndex > 0);
  const hasSelectedRows = table.getFilteredSelectedRowModel().rows.length > 0;
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const cellSelection = useCellRangeSelection({
    enabled: enableCellSelection,
    containerRef: bodyRef,
  });

  const renderRow = (row: Row<TData>) => {
    const value = getItemValue(row.original);
    const tableRow = (
      <TableRow
        className={cn(onRowClick !== undefined && 'hover:bg-muted/50 cursor-pointer')}
        data-state={row.getIsSelected() && 'selected'}
        onClick={
          onRowClick === undefined
            ? undefined
            : (event) => {
                if ((event.target as HTMLElement).closest(INTERACTIVE_SELECTOR) !== null) {
                  return;
                }
                onRowClick(row.original);
              }
        }
      >
        {row.getVisibleCells().map((cell, columnIndex) => (
          <TableCell
            key={cell.id}
            className={cn(
              'relative h-10 py-1',
              getRowClassName?.(row.original) ?? (background ? 'bg-background' : undefined),
              alignmentClass(cell.column),
              cell.column.columnDef.meta?.className,
              enableCellSelection &&
                cell.column.columnDef.meta?.selectable !== false &&
                cellSelection.isSelected(row.index, columnIndex) &&
                'bg-primary/15',
            )}
            data-cell-col={
              enableCellSelection && cell.column.columnDef.meta?.selectable !== false
                ? columnIndex
                : undefined
            }
            data-cell-row={
              enableCellSelection && cell.column.columnDef.meta?.selectable !== false
                ? row.index
                : undefined
            }
            style={{
              ...getCommonPinningStyles({ column: cell.column, withBorder: true }),
              ...widthStyle(cell.column, layout),
            }}
          >
            <CellContent cell={cell} />
          </TableCell>
        ))}
      </TableRow>
    );
    const item = sortable ? (
      <SortableItem asChild value={value}>
        {tableRow}
      </SortableItem>
    ) : (
      tableRow
    );
    const actions = rowMenu?.(row.original);
    return (
      <React.Fragment key={value}>
        {actions === undefined ? item : <RowContextMenu actions={actions}>{item}</RowContextMenu>}
      </React.Fragment>
    );
  };

  const tableElement = (
    <>
      <Table className={layout === 'fixed' ? 'table-fixed' : undefined}>
        <TableHeader className={fill ? '[&_th]:sticky [&_th]:top-0 [&_th]:z-10' : undefined}>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className={cn(
                    background && 'bg-background',
                    alignmentClass(header.column),
                    header.column.columnDef.meta?.className,
                  )}
                  colSpan={header.colSpan}
                  style={{
                    ...getCommonPinningStyles({ column: header.column, withBorder: true }),
                    ...widthStyle(header.column, layout),
                  }}
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <SortableContentIf enabled={sortable}>
          <TableBody>
            {hasRows ? (
              rows.map(renderRow)
            ) : (
              <TableRow>
                <TableCell className="h-24 text-center" colSpan={table.getAllColumns().length}>
                  {emptyText}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </SortableContentIf>
      </Table>
      {sortable ? (
        <SortableOverlay>
          <div className="bg-primary/10 size-full rounded-none" />
        </SortableOverlay>
      ) : null}
    </>
  );

  return (
    <div
      className={cn(
        'flex w-full flex-col gap-2.5',
        fill ? 'h-[calc(100svh-var(--page-chrome,6rem))] min-h-0' : 'overflow-auto',
        className,
      )}
      {...props}
    >
      {fill ? <div className="shrink-0">{children}</div> : children}
      <div
        ref={bodyRef}
        className={cn(
          showBorder && 'rounded-md border',
          fill ? 'min-h-0 flex-1 overflow-auto' : 'overflow-hidden',
        )}
        {...(enableCellSelection ? cellSelection.containerHandlers : {})}
      >
        {sortable ? (
          <Sortable
            getItemValue={(item) => getItemValue(item.original)}
            value={rows}
            onValueChange={onValueChange}
          >
            {tableElement}
          </Sortable>
        ) : (
          tableElement
        )}
      </div>
      <div className={cn('flex flex-col gap-2.5', fill && 'shrink-0')}>
        {showPagination ? (
          <DataTablePagination
            enableSelection={enableSelection}
            status={
              hasCellSelectionSummary(cellSelection.stats) ? (
                <DataTableCellSelectionStatus stats={cellSelection.stats} />
              ) : null
            }
            table={table}
          />
        ) : null}
        {actionBar !== undefined && hasSelectedRows ? actionBar : null}
      </div>
    </div>
  );
};
