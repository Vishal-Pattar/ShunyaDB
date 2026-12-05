import type { AuditEntry } from "@/bindings";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  isLoading: boolean;
}

export function AuditLogPanel({ entries, isLoading }: AuditLogPanelProps) {
  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading audit log…</p>;
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No audit entries recorded yet. Connect to a profile to log session activity.
      </p>
    );
  }

  return (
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
              <TableCell className="max-w-xs truncate">{entry.statementPreview}</TableCell>
              <TableCell>{entry.status}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
