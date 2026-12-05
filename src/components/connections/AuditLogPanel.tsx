import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  History,
  RefreshCw,
} from "lucide-react";
import type { AuditEntry } from "@/bindings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  isLoading: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onRefresh: () => void;
  onClose: () => void;
}

export function AuditLogPanel({
  entries,
  total,
  page,
  pageSize,
  isLoading,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  onClose,
}: AuditLogPanelProps) {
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
                  <TableHead>Timestamp (UTC)</TableHead>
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
                      {entry.timestampUtc.replace("T", " ").slice(0, 19)}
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
          <Select
            value={String(pageSize)}
            onValueChange={(val) => {
              onPageSizeChange(Number(val));
              onPageChange(0);
            }}
          >
            <SelectTrigger aria-label="Rows per page" className="h-7 w-[92px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="25">25 / page</SelectItem>
              <SelectItem value="50">50 / page</SelectItem>
              <SelectItem value="100">100 / page</SelectItem>
            </SelectContent>
          </Select>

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
