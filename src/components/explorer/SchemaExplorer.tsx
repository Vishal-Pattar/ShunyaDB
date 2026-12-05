import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Braces,
  Columns3,
  Eye,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { SchemaItem } from "@/bindings";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface SchemaExplorerProps {
  items: SchemaItem[];
  objectType: "tables" | "collections";
  isLoading: boolean;
  errorMessage: string | null;
  selectedName: string | null;
  isReadOnly?: boolean;
  onRefresh: () => void;
  onSelect: (item: SchemaItem) => void;
  onOpen: (item: SchemaItem) => void;
  onViewSchema: (item: SchemaItem) => void;
  onCreateObject: () => void;
  onRenameObject: (item: SchemaItem) => void;
  onDropObject: (item: SchemaItem) => void;
}

export function SchemaExplorer({
  items,
  objectType,
  isLoading,
  errorMessage,
  selectedName,
  isReadOnly = false,
  onRefresh,
  onSelect,
  onOpen,
  onViewSchema,
  onCreateObject,
  onRenameObject,
  onDropObject,
}: SchemaExplorerProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.schema.toLowerCase().includes(q),
    );
  }, [items, filter]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 36,
    overscan: 12,
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center gap-2 shrink-0">
        <div className="relative flex-1">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${items.length} ${objectType}...`}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-9 shrink-0"
              aria-label={`New ${objectType === "collections" ? "collection" : "table"}`}
              disabled={isReadOnly}
              onClick={onCreateObject}
            >
              <Plus className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isReadOnly
              ? "Read-only session"
              : `New ${objectType === "collections" ? "collection" : "table"}`}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-9 shrink-0"
              aria-label="Refresh schema"
              onClick={onRefresh}
              disabled={isLoading}
            >
              <RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh schema</TooltipContent>
        </Tooltip>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground px-1">Loading schema...</p>}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}

      {!isLoading && !errorMessage && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground px-1 py-2">
          {items.length === 0 ? `No ${objectType} found.` : `No matching ${objectType}.`}
        </p>
      )}

      {filtered.length > 0 && (
        <div ref={parentRef} className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1">
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {virtualizer.getVirtualItems().map((vRow) => {
              const item = filtered[vRow.index];
              if (!item) return null;
              const fullName =
                item.kind === "collection" || item.schema === "main"
                  ? item.name
                  : `${item.schema}.${item.name}`;
              const isSelected = selectedName === fullName;
              const ObjectIcon =
                item.kind === "collection" ? Braces : item.kind === "view" ? Eye : Table2;

              return (
                <div
                  key={`${item.schema}.${item.name}`}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`group flex items-center justify-between gap-1 rounded-md px-2 text-sm font-mono transition-colors ${
                    isSelected
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "text-sidebar-foreground hover:bg-sidebar-accent/70"
                  }`}
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onSelect(item)}
                        onDoubleClick={() => onOpen(item)}
                        className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        <ObjectIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        <span className="truncate">{fullName}</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      Double-click to open {item.kind === "collection" ? "documents" : "rows"}
                    </TooltipContent>
                  </Tooltip>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.kind === "view" && (
                      <span className="text-xs font-sans uppercase text-muted-foreground">
                        view
                      </span>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-6 opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 text-muted-foreground"
                          aria-label={`Actions for ${fullName}`}
                        >
                          <MoreVertical className="size-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem onClick={() => onOpen(item)}>
                          <Table2 className="size-3.5" />
                          Open Data
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onViewSchema(item)}>
                          <Columns3 className="size-3.5" />
                          View Schema
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          disabled={isReadOnly}
                          onClick={() => onRenameObject(item)}
                        >
                          <Pencil className="size-3.5" />
                          Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={isReadOnly}
                          onClick={() => onDropObject(item)}
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
