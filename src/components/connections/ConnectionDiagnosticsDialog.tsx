import { AlertTriangle, CheckCircle2, CircleSlash, LoaderCircle, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type ConnectionDiagnosticsReport,
  type ConnectionProfile,
  commands,
  type DiagnosticStepStatus,
} from "@/bindings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatError } from "@/lib/errors";

interface ConnectionDiagnosticsDialogProps {
  connection: ConnectionProfile | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEditConnection?: (connection: ConnectionProfile) => void;
}

function StepIcon({ status }: { status: DiagnosticStepStatus }) {
  switch (status) {
    case "passed":
      return <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />;
    case "failed":
      return <XCircle className="size-4 text-destructive shrink-0 mt-0.5" />;
    case "warning":
      return <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />;
    case "skipped":
      return <CircleSlash className="size-4 text-muted-foreground shrink-0 mt-0.5" />;
  }
}

export function ConnectionDiagnosticsDialog({
  connection,
  open,
  onOpenChange,
  onEditConnection,
}: ConnectionDiagnosticsDialogProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [report, setReport] = useState<ConnectionDiagnosticsReport | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const runDiagnostics = useCallback(async (connId: string) => {
    setIsRunning(true);
    setRunError(null);
    try {
      const res = await commands.diagnoseConnection(connId);
      setReport(res);
    } catch (err) {
      setRunError(formatError(err));
    } finally {
      setIsRunning(false);
    }
  }, []);

  useEffect(() => {
    if (open && connection) {
      setReport(null);
      void runDiagnostics(connection.id);
    }
  }, [open, connection, runDiagnostics]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Connection Diagnostics</DialogTitle>
          <DialogDescription>
            {connection
              ? `Checking ${connection.name} (${connection.engine === "sqlite" ? connection.database : `${connection.host}:${connection.port}`})`
              : "Step-by-step connection health check."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {isRunning && (
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin text-primary" />
              Running profile, network, TLS, and driver checks...
            </div>
          )}

          {runError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              {runError}
            </div>
          )}

          {report && (
            <>
              <div
                className={`flex items-center justify-between gap-2 rounded-md border p-2.5 text-xs ${
                  report.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "border-destructive/40 bg-destructive/10 text-destructive"
                }`}
              >
                <span className="font-medium">{report.summary}</span>
                <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                  {report.totalLatencyMs}ms
                </Badge>
              </div>

              <div className="space-y-2">
                {report.steps.map((step) => (
                  <div
                    key={step.id}
                    className="rounded-md border border-border bg-card/60 p-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <StepIcon status={step.status} />
                        <div className="min-w-0">
                          <div className="font-medium text-foreground">{step.label}</div>
                          <p className="text-muted-foreground break-words">{step.detail}</p>
                        </div>
                      </div>
                      {step.latencyMs !== null && (
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {step.latencyMs}ms
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          {connection && onEditConnection && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
                onEditConnection(connection);
              }}
            >
              Edit Connection
            </Button>
          )}
          {connection && (
            <Button
              type="button"
              disabled={isRunning}
              onClick={() => void runDiagnostics(connection.id)}
            >
              Re-run Checks
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
