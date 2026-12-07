import { save } from "@tauri-apps/plugin-dialog";
import { ChevronLeft, ChevronRight, Columns3, Download, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  commands,
  type ExportFormat,
  type QueryResult,
  type SessionSafetyState,
  type TableColumnInfo,
} from "@/bindings";
import { ErrorAlert } from "@/components/ErrorAlert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { UiError } from "@/lib/errors";
import { formatRelativeTime } from "@/lib/formatTimestamp";
import { DataGrid } from "./DataGrid";
import { DocumentList } from "./DocumentList";
import { JsonInspector } from "./JsonInspector";

interface TableDataViewProps {
  session: SessionSafetyState;
  title: string;
  page: number;
  isLoading: boolean;
  result: QueryResult | null;
  structure?: TableColumnInfo[];
  lastFetchedAt?: number | null;
  errorMessage: UiError | string | null;
  onFetchPage: (page: number) => void;
  onDiagnose?: () => void;
  onEditConnection?: () => void;
  onUnlockWrites?: () => void;
  onViewSchema: () => void;
  onMongoDocumentAction?: (operation: string, queryText: string) => void;
  onInlineSave: (
    column: string,
    newValue: string | null,
    pkColumn: string,
    pkValue: string,
  ) => Promise<void>;
}

export function TableDataView({
  session,
  title,
  page,
  isLoading,
  result,
  structure,
  lastFetchedAt,
  errorMessage,
  onFetchPage,
  onDiagnose,
  onEditConnection,
  onUnlockWrites,
  onViewSchema,
  onMongoDocumentAction,
  onInlineSave,
}: TableDataViewProps) {
  const [inspectedJson, setInspectedJson] = useState<{ title: string; raw: string } | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!lastFetchedAt) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [lastFetchedAt]);

  const hasMore = result ? result.data.hasMore : false;
  const elapsedMs = result ? result.data.elapsedMs : null;

  const handleExport = async (format: ExportFormat) => {
    if (!result) return;
    setExportStatus(null);
    const filePath = await save({
      defaultPath: `${title.replace(/[^a-zA-Z0-9._-]/g, "_")}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!filePath) return;
    await commands.exportQueryResult(filePath, format, result);
    setExportStatus(`Exported ${format.toUpperCase()} to ${filePath}`);
  };

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden">
      {errorMessage && (
        <ErrorAlert
          error={errorMessage}
          className="m-3 shrink-0"
          onRetry={() => onFetchPage(page)}
          onDiagnose={onDiagnose}
          onEditConnection={onEditConnection}
          onUnlockWrites={onUnlockWrites}
        />
      )}

      {exportStatus && (
        <div className="mx-3 mt-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2 text-xs text-emerald-700 dark:text-emerald-400 shrink-0">
          {exportStatus}
        </div>
      )}

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
          Loading {title}...
        </div>
      ) : result ? (
        <div className="flex-1 min-h-0">
          {result.type === "relational" ? (
            <DataGrid
              data={result.data}
              structure={structure}
              isReadOnly={session.isReadOnly}
              canInlineEdit
              onInspectJson={(t, raw) => setInspectedJson({ title: t, raw })}
              onInlineSave={onInlineSave}
            />
          ) : (
            <DocumentList
              data={result.data}
              readOnly={session.isReadOnly}
              onMongoDocumentAction={onMongoDocumentAction}
            />
          )}
        </div>
      ) : (
        <div className="flex-1" />
      )}

      <div className="h-11 shrink-0 border-t border-border bg-sidebar px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-mono font-medium truncate">{title}</span>
          <span className="text-[11px] font-mono text-muted-foreground shrink-0">
            Page {page + 1}
          </span>
          {elapsedMs !== null && (
            <span className="text-[11px] font-mono text-muted-foreground shrink-0">
              {elapsedMs}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-[11px]"
            onClick={onViewSchema}
          >
            <Columns3 className="size-3" />
            Schema
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px] text-muted-foreground"
                aria-label="Refresh table"
                disabled={isLoading}
                onClick={() => onFetchPage(page)}
              >
                <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
                {lastFetchedAt ? formatRelativeTime(lastFetchedAt, nowMs) : "Refresh"}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh table</TooltipContent>
          </Tooltip>
          {result && (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px]"
                onClick={() => void handleExport("csv")}
              >
                <Download className="size-3" />
                CSV
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px]"
                onClick={() => void handleExport("json")}
              >
                <Download className="size-3" />
                JSON
              </Button>
            </>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Previous page"
            disabled={isLoading || page === 0}
            onClick={() => onFetchPage(page - 1)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Next page"
            disabled={isLoading || !hasMore}
            onClick={() => onFetchPage(page + 1)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>

      <Sheet open={Boolean(inspectedJson)} onOpenChange={(open) => !open && setInspectedJson(null)}>
        <SheetContent side="right" className="w-[420px] sm:max-w-lg p-4">
          <SheetHeader>
            <SheetTitle>{inspectedJson?.title ?? "JSON Inspector"}</SheetTitle>
            <SheetDescription>Formatted JSON / BSON value</SheetDescription>
          </SheetHeader>
          {inspectedJson && (
            <div className="mt-4">
              <JsonInspector title={inspectedJson.title} rawJson={inspectedJson.raw} />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
