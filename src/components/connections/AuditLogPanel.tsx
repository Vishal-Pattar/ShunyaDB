import type { AuditEntry } from "@/bindings";
import { Badge } from "@/components/ui/badge";

interface AuditLogPanelProps {
  entries: AuditEntry[];
  isLoading: boolean;
}

export function AuditLogPanel({ entries, isLoading }: AuditLogPanelProps) {
  if (isLoading) {
    return <p className="text-xs text-muted-foreground">Loading audit log...</p>;
  }

  if (entries.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No audit entries recorded yet. Connect to a profile to log session activity.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-border bg-muted/50 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Timestamp (UTC)</th>
            <th className="px-3 py-2 font-medium">Connection</th>
            <th className="px-3 py-2 font-medium">Env</th>
            <th className="px-3 py-2 font-medium">Kind</th>
            <th className="px-3 py-2 font-medium">Statement</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border font-mono">
          {entries.map((entry) => (
            <tr key={entry.id} className="hover:bg-muted/30">
              <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                {entry.timestampUtc.replace("T", " ").slice(0, 19)}
              </td>
              <td className="px-3 py-1.5 font-sans font-medium">{entry.connectionName}</td>
              <td className="px-3 py-1.5">
                <Badge
                  variant={entry.environment === "prod" ? "destructive" : "secondary"}
                  className="uppercase"
                >
                  {entry.environment}
                </Badge>
              </td>
              <td className="px-3 py-1.5">{entry.statementKind}</td>
              <td className="px-3 py-1.5 max-w-xs truncate">{entry.statementPreview}</td>
              <td className="px-3 py-1.5">{entry.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
