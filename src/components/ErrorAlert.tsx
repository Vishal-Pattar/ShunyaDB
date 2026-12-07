import { Check, Copy, X } from "lucide-react";
import { useState } from "react";
import type { DiagnosticQuickAction } from "@/bindings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toUiError, type UiError } from "@/lib/errors";

interface ErrorAlertProps {
  error: UiError | string | null;
  className?: string;
  onRetry?: () => void;
  onDiagnose?: () => void;
  onEditConnection?: () => void;
  onUnlockWrites?: () => void;
  onDismiss?: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  network: "Network",
  tls: "TLS / SSL",
  auth: "Auth",
  notFound: "Not Found",
  syntax: "Syntax",
  permission: "Permission",
  readOnly: "Read-Only",
  timeout: "Timeout",
  config: "Config",
  unknown: "Error",
};

export function ErrorAlert({
  error,
  className = "",
  onRetry,
  onDiagnose,
  onEditConnection,
  onUnlockWrites,
  onDismiss,
}: ErrorAlertProps) {
  const [copied, setCopied] = useState(false);

  if (!error) return null;
  const uiErr = typeof error === "string" ? toUiError(error) : error;
  const diag = uiErr.diagnosis;

  const handleCopy = async () => {
    const text = [
      diag ? `${diag.title}` : null,
      `${uiErr.code ? `[${uiErr.code}] ` : ""}${uiErr.message}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  const renderQuickAction = (action: DiagnosticQuickAction | null | undefined) => {
    if (!action) return null;
    switch (action) {
      case "retry":
        return onRetry ? (
          <Button type="button" size="xs" variant="outline" onClick={onRetry}>
            Retry
          </Button>
        ) : null;
      case "runDiagnostics":
        return onDiagnose ? (
          <Button type="button" size="xs" variant="outline" onClick={onDiagnose}>
            Diagnose
          </Button>
        ) : null;
      case "editConnection":
        return onEditConnection ? (
          <Button type="button" size="xs" variant="outline" onClick={onEditConnection}>
            Edit Connection
          </Button>
        ) : null;
      case "unlockWrites":
        return onUnlockWrites ? (
          <Button type="button" size="xs" variant="outline" onClick={onUnlockWrites}>
            Unlock Writes
          </Button>
        ) : null;
    }
  };

  return (
    <div
      role="alert"
      className={`rounded-md border border-destructive/45 bg-destructive/10 p-3 text-xs text-foreground space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span className="font-semibold text-destructive">
            {diag ? diag.title : "Operation failed"}
          </span>
          {diag && (
            <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-mono">
              {CATEGORY_LABELS[diag.category] ?? diag.category}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Copy error details"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
          </Button>
          {onDismiss && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Dismiss error"
              onClick={onDismiss}
            >
              <X className="size-3" />
            </Button>
          )}
        </div>
      </div>

      <pre className="rounded bg-background/80 border border-destructive/25 px-2.5 py-2 text-[11px] font-mono text-foreground whitespace-pre-wrap break-words select-text leading-relaxed">
        {uiErr.message}
      </pre>

      {(diag?.quickAction || onDiagnose) && (
        <div className="flex flex-wrap items-center gap-2">
          {renderQuickAction(diag?.quickAction)}
          {diag?.quickAction !== "runDiagnostics" && onDiagnose && (
            <Button type="button" size="xs" variant="ghost" onClick={onDiagnose}>
              Diagnose
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
