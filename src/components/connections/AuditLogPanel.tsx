import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  History,
  Info,
  RefreshCw,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { AuditEntry } from "@/bindings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatRelativeTime, formatTimestamp, resolveTimezoneLabel } from "@/lib/formatTimestamp";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  timezone: string;
  lastFetchedAt?: number | null;
  isLoading: boolean;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
  onClose: () => void;
}

export function AuditLogPanel({
  entries,
  total,
  page,
  pageSize,
  timezone,
  lastFetchedAt,
  isLoading,
  onPageChange,
  onRefresh,
  onClose,
}: AuditLogPanelProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!lastFetchedAt) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [lastFetchedAt]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : page * pageSize + 1;
  const end = Math.min(total, (page + 1) * pageSize);

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden bg-background">
      <div className="h-11 shrink-0 border-b border-border bg-sidebar px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <History className="size-4 shrink-0 text-primary" />
          <h1 className="text-sm font-semibold truncate">Local Audit Log</h1>
          <Badge variant="outline" className="font-mono text-xs shrink-0">
            {total} {total === 1 ? "entry" : "entries"}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            disabled={isLoading}
            onClick={onRefresh}
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={onClose}
          >
            <ArrowLeft className="size-3.5" />
            Back
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading audit log…</p>
        ) : entries.length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No audit entries recorded yet. Connect to a profile to log session activity.
          </div>
        ) : (
          <div className="rounded-md border border-border">
            <Table className="text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <span className="inline-flex items-center gap-1.5">
                      <span>Timestamp</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label="Timestamp timezone info"
                            className="inline-flex items-center text-muted-foreground hover:text-foreground"
                          >
                            <Info className="size-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          Converted to {resolveTimezoneLabel(timezone)}
                        </TooltipContent>
                      </Tooltip>
                    </span>
                  </TableHead>
                  <TableHead>Connection</TableHead>
                  <TableHead>Env</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Statement</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono">
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatTimestamp(entry.timestampUtc, timezone)}
                    </TableCell>
                    <TableCell className="font-sans font-medium">{entry.connectionName}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          entry.environment === "prod"
                            ? "destructive"
                            : entry.environment === "staging"
                              ? "warning"
                              : "success"
                        }
                        className="uppercase"
                      >
                        {entry.environment}
                      </Badge>
                    </TableCell>
                    <TableCell>{entry.statementKind}</TableCell>
                    <TableCell className="max-w-md">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="block truncate">{entry.statementPreview}</span>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-md break-all font-mono text-xs">
                          {entry.statementPreview}
                        </TooltipContent>
                      </Tooltip>
                    </TableCell>
                    <TableCell>{entry.status}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="h-11 shrink-0 border-t border-border bg-sidebar px-4 flex items-center justify-between gap-3">
        <span className="text-xs font-mono text-muted-foreground">
          {total === 0 ? "0 entries" : `Showing ${start}–${end} of ${total}`}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-muted-foreground"
                aria-label="Refresh audit log"
                disabled={isLoading}
                onClick={onRefresh}
              >
                <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
                {lastFetchedAt ? formatRelativeTime(lastFetchedAt, nowMs) : "Refresh"}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh audit log</TooltipContent>
          </Tooltip>
          <span className="text-xs font-mono text-muted-foreground">
            Page {page + 1} of {totalPages}
          </span>

          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="First page"
              disabled={isLoading || page === 0}
              onClick={() => onPageChange(0)}
            >
              <ChevronsLeft className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Previous page"
              disabled={isLoading || page === 0}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Next page"
              disabled={isLoading || page + 1 >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              <ChevronRight className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Last page"
              disabled={isLoading || page + 1 >= totalPages}
              onClick={() => onPageChange(totalPages - 1)}
            >
              <ChevronsRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
