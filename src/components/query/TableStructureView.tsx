import { RefreshCw, Table2 } from "lucide-react";
import type { TableColumnInfo } from "@/bindings";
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

interface TableStructureViewProps {
  title: string;
  isCollection: boolean;
  columns: TableColumnInfo[];
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  onOpenData: () => void;
}

export function TableStructureView({
  title,
  isCollection,
  columns,
  isLoading,
  errorMessage,
  onRefresh,
  onOpenData,
}: TableStructureViewProps) {
  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden bg-background">
      {errorMessage && (
        <div className="m-3 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive shrink-0">
          {errorMessage}
        </div>
      )}

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
          Loading schema for {title}...
        </div>
      ) : columns.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-sm text-muted-foreground">
          {isCollection
            ? "No documents found to infer fields."
            : "No columns found for this object."}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto p-4">
          <div className="rounded-md border border-border">
            <Table className="text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead>{isCollection ? "Field" : "Column"}</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Nullable</TableHead>
                  <TableHead>Default</TableHead>
                  <TableHead>Key</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono">
                {columns.map((col) => (
                  <TableRow key={col.name}>
                    <TableCell className="font-medium text-foreground">{col.name}</TableCell>
                    <TableCell className="text-primary">{col.dataType}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {col.nullable ? "YES" : "NO"}
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-xs truncate">
                      {col.defaultValue ?? "—"}
                    </TableCell>
                    <TableCell>
                      {col.isPrimaryKey && (
                        <Badge variant="outline" className="text-[10px] uppercase">
                          PK
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="h-11 shrink-0 border-t border-border bg-sidebar px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-mono font-medium truncate">{title}</span>
          <span className="text-xs font-mono text-muted-foreground shrink-0">
            {columns.length} {isCollection ? "fields" : "columns"}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onOpenData}
          >
            <Table2 className="size-3.5" />
            Data
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Refresh schema"
            disabled={isLoading}
            onClick={onRefresh}
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>
    </div>
  );
}
