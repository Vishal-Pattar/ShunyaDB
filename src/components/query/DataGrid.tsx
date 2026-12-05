import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowUpDown, Braces, Check, Pencil, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { CellValue, RowPage } from "@/bindings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface DataGridProps {
  data: RowPage;
  isReadOnly: boolean;
  canInlineEdit: boolean;
  onInspectJson: (title: string, raw: string) => void;
  onInlineSave?: (
    column: string,
    newValue: string | null,
    pkColumn: string,
    pkValue: string,
  ) => Promise<void>;
}

function formatCell(cell: CellValue): string {
  switch (cell.kind) {
    case "null":
      return "NULL";
    case "bool":
      return cell.value ? "true" : "false";
    case "int":
    case "float":
      return String(cell.value);
    case "text":
    case "json":
      return cell.value;
  }
}

export function DataGrid({
  data,
  isReadOnly,
  canInlineEdit,
  onInspectJson,
  onInlineSave,
}: DataGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number;
    colIdx: number;
    draft: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const columns = useMemo<ColumnDef<CellValue[]>[]>(
    () =>
      data.columns.map((col, colIdx) => ({
        id: col.name,
        accessorFn: (row) => {
          const cell = row[colIdx];
          return cell ? formatCell(cell) : "";
        },
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
            className="flex items-center gap-1 font-semibold hover:text-foreground text-left"
          >
            <span>{col.name}</span>
            <span className="text-[10px] font-normal text-muted-foreground">{col.dataType}</span>
            <ArrowUpDown className="size-3 text-muted-foreground" />
          </button>
        ),
        cell: ({ row }) => {
          const cell = row.original[colIdx];
          if (!cell) return null;

          const isEditing = editingCell?.rowIdx === row.index && editingCell?.colIdx === colIdx;

          if (isEditing && editingCell) {
            return (
              <div className="flex items-center gap-1">
                <Input
                  value={editingCell.draft}
                  onChange={(e) => setEditingCell({ ...editingCell, draft: e.target.value })}
                  className="h-6 w-32 px-1.5 text-xs font-mono"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={isSaving}
                  aria-label="Save cell"
                  onClick={async () => {
                    const pkCol = data.columns[0]?.name;
                    const pkCell = row.original[0];
                    if (!pkCol || !pkCell || !onInlineSave) return;
                    setIsSaving(true);
                    try {
                      await onInlineSave(
                        col.name,
                        editingCell.draft === "NULL" ? null : editingCell.draft,
                        pkCol,
                        formatCell(pkCell),
                      );
                      setEditingCell(null);
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                >
                  <Check className="size-3 text-emerald-500" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Cancel edit"
                  onClick={() => setEditingCell(null)}
                >
                  <X className="size-3" />
                </Button>
              </div>
            );
          }

          const formatted = formatCell(cell);
          const isJson =
            cell.kind === "json" || (formatted.startsWith("{") && formatted.endsWith("}"));

          return (
            <div className="flex items-center justify-between gap-1.5 group">
              <span
                className={`truncate max-w-[260px] ${
                  cell.kind === "null" ? "italic text-muted-foreground" : ""
                }`}
              >
                {formatted}
              </span>
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                {isJson && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Inspect ${col.name} JSON`}
                    onClick={() => onInspectJson(`${col.name} (row ${row.index + 1})`, formatted)}
                    className="size-5"
                  >
                    <Braces className="size-3 text-emerald-500" />
                  </Button>
                )}
                {!isReadOnly && canInlineEdit && colIdx > 0 && onInlineSave && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${col.name}`}
                    onClick={() =>
                      setEditingCell({
                        rowIdx: row.index,
                        colIdx,
                        draft: cell.kind === "null" ? "" : formatted,
                      })
                    }
                    className="size-5"
                  >
                    <Pencil className="size-3 text-muted-foreground" />
                  </Button>
                )}
              </div>
            </div>
          );
        },
      })),
    [data.columns, editingCell, isReadOnly, canInlineEdit, isSaving, onInspectJson, onInlineSave],
  );

  const table = useReactTable({
    data: data.rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const tableRows = table.getRowModel().rows;
  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });

  if (data.columns.length === 0) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Statement completed in {data.elapsedMs}ms (no columns returned).
      </div>
    );
  }

  const virtualItems = rowVirtualizer.getVirtualItems();
  const topPad = virtualItems[0]?.start ?? 0;
  const lastItem = virtualItems[virtualItems.length - 1];
  const bottomPad = lastItem ? rowVirtualizer.getTotalSize() - lastItem.end : 0;

  return (
    <div ref={parentRef} className="h-full w-full overflow-auto">
      <Table className="text-xs font-mono">
        <TableHeader className="sticky top-0 z-10 bg-muted">
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id}>
              {hg.headers.map((header) => (
                <TableHead key={header.id} className="whitespace-nowrap">
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {tableRows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={data.columns.length}
                className="py-6 text-center text-muted-foreground font-sans"
              >
                0 rows on this page.
              </TableCell>
            </TableRow>
          ) : (
            <>
              {topPad > 0 && (
                <TableRow style={{ height: `${topPad}px` }}>
                  <TableCell colSpan={data.columns.length} className="p-0" />
                </TableRow>
              )}
              {virtualItems.map((vRow) => {
                const row = tableRows[vRow.index];
                if (!row) return null;
                return (
                  <TableRow key={row.id} style={{ height: `${vRow.size}px` }}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className="py-1 whitespace-nowrap">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
              {bottomPad > 0 && (
                <TableRow style={{ height: `${bottomPad}px` }}>
                  <TableCell colSpan={data.columns.length} className="p-0" />
                </TableRow>
              )}
            </>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
