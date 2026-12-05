import { useVirtualizer } from "@tanstack/react-virtual";
import { RefreshCw, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { SchemaItem } from "@/bindings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface SchemaExplorerProps {
  items: SchemaItem[];
  isLoading: boolean;
  errorMessage: string | null;
  selectedName: string | null;
  onRefresh: () => void;
  onSelect: (item: SchemaItem) => void;
}

export function SchemaExplorer({
  items,
  isLoading,
  errorMessage,
  selectedName,
  onRefresh,
  onSelect,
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
    estimateSize: () => 28,
    overscan: 12,
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${items.length} objects...`}
            className="h-7.5 pl-8 text-xs"
          />
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-7.5 shrink-0"
              aria-label="Refresh schema"
              onClick={onRefresh}
              disabled={isLoading}
            >
              <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh schema</TooltipContent>
        </Tooltip>
      </div>

      {isLoading && <p className="text-xs text-muted-foreground px-1">Loading schema...</p>}

      {errorMessage && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-xs text-destructive">
          {errorMessage}
        </div>
      )}

      {!isLoading && !errorMessage && filtered.length === 0 && (
        <p className="text-xs text-muted-foreground px-1">
          {items.length === 0 ? "No tables or collections found." : "No matching objects."}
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

              return (
                <button
                  key={`${item.schema}.${item.name}`}
                  type="button"
                  onClick={() => onSelect(item)}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`flex items-center justify-between gap-2 rounded px-2 text-left text-[12.5px] font-mono truncate transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                    isSelected
                      ? "bg-accent text-accent-foreground font-medium"
                      : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                  }`}
                >
                  <span className="truncate">{fullName}</span>
                  {item.kind === "view" && (
                    <span className="text-[10px] font-sans uppercase text-muted-foreground shrink-0">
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
