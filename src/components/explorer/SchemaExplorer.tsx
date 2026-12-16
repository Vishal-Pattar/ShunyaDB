import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Braces,
  ChevronDown,
  ChevronRight,
  Columns3,
  Eraser,
  Eye,
  Folder,
  FolderOpen,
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
  onTruncateObject: (item: SchemaItem) => void;
  onTruncateDatabase: () => void;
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
  onTruncateObject,
  onTruncateDatabase,
}: SchemaExplorerProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  const [expandedSchemas, setExpandedSchemas] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.schema.toLowerCase().includes(q),
    );
  }, [items, filter]);

  type TreeNode =
    | { kind: "folder"; schema: string; count: number; expanded: boolean }
    | { kind: "item"; item: SchemaItem; indented: boolean };

  const visibleNodes = useMemo<TreeNode[]>(() => {
    if (filtered.length === 0) return [];

    const grouped = new Map<string, SchemaItem[]>();
    for (const item of filtered) {
      const list = grouped.get(item.schema);
      if (list) list.push(item);
      else grouped.set(item.schema, [item]);
    }

    const schemaNames = Array.from(grouped.keys()).sort((a, b) => {
      if (a === "public") return -1;
      if (b === "public") return 1;
      return a.localeCompare(b);
    });

    const useFolders =
      objectType === "tables" &&
      (schemaNames.length > 1 || (schemaNames.length === 1 && schemaNames[0] !== "main"));

    if (!useFolders) {
      return filtered.map((item) => ({ kind: "item", item, indented: false }));
    }

    const isFiltering = filter.trim().length > 0;
    const nodes: TreeNode[] = [];
    for (const schema of schemaNames) {
      const children = grouped.get(schema) ?? [];
      const defaultOpen = schema === "public" || schema === schemaNames[0];
      const expanded = isFiltering ? true : (expandedSchemas[schema] ?? defaultOpen);
      nodes.push({ kind: "folder", schema, count: children.length, expanded });
      if (expanded) {
        for (const item of children) {
          nodes.push({ kind: "item", item, indented: true });
        }
      }
    }
    return nodes;
  }, [filtered, objectType, filter, expandedSchemas]);

  const virtualizer = useVirtualizer({
    count: visibleNodes.length,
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
              className="shrink-0"
              aria-label="Refresh schema"
              onClick={onRefresh}
              disabled={isLoading}
            >
              <RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh schema</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="shrink-0"
                    aria-label="Object actions"
                  >
                    <MoreVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={isReadOnly} onClick={onCreateObject}>
                    <Plus className="size-3.5" />
                    New {objectType === "collections" ? "collection" : "table"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={isReadOnly || items.every((i) => i.kind === "view")}
                    onClick={onTruncateDatabase}
                  >
                    <Eraser className="size-3.5" />
                    Truncate {objectType}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </TooltipTrigger>
          <TooltipContent>Object actions</TooltipContent>
        </Tooltip>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground px-1">Loading schema...</p>}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
        >
          <span className="block truncate" title={errorMessage}>
            {errorMessage}
          </span>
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
              const node = visibleNodes[vRow.index];
              if (!node) return null;

              if (node.kind === "folder") {
                const FolderIcon = node.expanded ? FolderOpen : Folder;
                return (
                  <button
                    key={`folder:${node.schema}`}
                    type="button"
                    aria-expanded={node.expanded}
                    onClick={() =>
                      setExpandedSchemas((prev) => ({
                        ...prev,
                        [node.schema]: !node.expanded,
                      }))
                    }
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className="flex items-center justify-between gap-2 rounded-md px-2 text-base font-mono text-sidebar-foreground hover:bg-sidebar-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {node.expanded ? (
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <FolderIcon
                        className={`size-4 shrink-0 text-amber-500 ${
                          node.expanded ? "fill-amber-500/35" : "fill-amber-500"
                        }`}
                      />
                      <span className="truncate font-medium">{node.schema}</span>
                    </span>
                    <span className="text-xs text-muted-foreground shrink-0">{node.count}</span>
                  </button>
                );
              }

              const { item, indented } = node;
              const fullName =
                item.kind === "collection" || item.schema === "main"
                  ? item.name
                  : `${item.schema}.${item.name}`;
              const displayLabel = indented ? item.name : fullName;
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
                  className={`group relative flex items-center justify-between gap-1 rounded-md pr-2 text-base font-mono transition-colors ${
                    indented ? "pl-7" : "pl-2"
                  } ${
                    isSelected
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "text-sidebar-foreground hover:bg-sidebar-accent/70"
                  }`}
                >
                  {indented && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-0 bottom-0 w-px bg-border/70"
                    />
                  )}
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
                        <span className="truncate font-medium">{displayLabel}</span>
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
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex shrink-0">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                className="shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 text-muted-foreground"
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
                              {item.kind !== "view" && (
                                <DropdownMenuItem
                                  disabled={isReadOnly}
                                  onClick={() => onTruncateObject(item)}
                                >
                                  <Eraser className="size-3.5" />
                                  Truncate
                                </DropdownMenuItem>
                              )}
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
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>{`Actions for ${fullName}`}</TooltipContent>
                    </Tooltip>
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
