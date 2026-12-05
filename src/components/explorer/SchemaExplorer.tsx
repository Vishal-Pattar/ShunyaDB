import { useVirtualizer } from "@tanstack/react-virtual";
import { Eye, RefreshCw, Search, Table2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SchemaItem } from "@/bindings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface SchemaExplorerProps {
  items: SchemaItem[];
  objectType: "tables" | "collections";
  isLoading: boolean;
  errorMessage: string | null;
  selectedName: string | null;
  onRefresh: () => void;
  onSelect: (item: SchemaItem) => void;
  onOpen: (item: SchemaItem) => void;
}

export function SchemaExplorer({
  items,
  objectType,
  isLoading,
  errorMessage,
  selectedName,
  onRefresh,
  onSelect,
  onOpen,
}: SchemaExplorerProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(
    () => () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
    },
    [],
  );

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

      {items.length > 0 && (
        <p className="px-1 text-sm text-muted-foreground">
          {objectType === "collections"
            ? "Click a collection to preview documents."
            : "Click a table to preview rows."}
        </p>
      )}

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
              const ObjectIcon = item.kind === "view" ? Eye : Table2;

              return (
                <button
                  key={`${item.schema}.${item.name}`}
                  type="button"
                  aria-pressed={isSelected}
                  title={`Click to preview ${item.kind === "collection" ? "documents" : "rows"}`}
                  onClick={() => {
                    onSelect(item);
                    if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
                    previewTimerRef.current = setTimeout(() => {
                      onOpen(item);
                      previewTimerRef.current = null;
                    }, 220);
                  }}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`flex items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm font-mono truncate transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isSelected
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "text-sidebar-foreground hover:bg-sidebar-accent/70"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ObjectIcon
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${isSelected ? "" : "text-muted-foreground"}`}
                    />
                    <span className="truncate">{fullName}</span>
                  </span>
                  {item.kind === "view" && (
                    <span className="text-xs font-sans uppercase text-muted-foreground shrink-0">
                      view
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
