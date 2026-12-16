import { Check, Copy, Pencil, RotateCcw, Unlock, X } from "lucide-react";
import { useState } from "react";
import type { DiagnosticQuickAction } from "@/bindings";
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
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-background/80 shadow-none hover:bg-background"
            onClick={onRetry}
          >
            <RotateCcw data-icon="inline-start" className="size-3.5" />
            Retry
          </Button>
        ) : null;
      // The recommended recovery action gets the solid primary treatment so it
      // reads clearly against the destructive tint (grey secondary muddies).
      case "runDiagnostics":
        return onDiagnose ? (
          <Button type="button" size="sm" onClick={onDiagnose}>
            Diagnose
          </Button>
        ) : null;
      case "editConnection":
        return onEditConnection ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-background/80 shadow-none hover:bg-background"
            onClick={onEditConnection}
          >
            <Pencil data-icon="inline-start" className="size-3.5" />
            Edit Connection
          </Button>
        ) : null;
      case "unlockWrites":
        return onUnlockWrites ? (
          <Button type="button" size="sm" onClick={onUnlockWrites}>
            <Unlock data-icon="inline-start" className="size-3.5" />
            Unlock Writes
          </Button>
        ) : null;
    }
  };

  return (
    <div
      role="alert"
      className={`rounded-md border border-destructive/45 bg-destructive/10 p-3 text-sm text-foreground space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span className="font-semibold text-destructive">
            {diag ? diag.title : "Operation failed"}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="text-foreground/80 hover:bg-background/70 hover:text-foreground"
            aria-label="Copy error details"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-500" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </Button>
          {onDismiss && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="text-foreground/80 hover:bg-background/70 hover:text-foreground"
              aria-label="Dismiss error"
              onClick={onDismiss}
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <pre className="rounded bg-background/80 border border-destructive/25 px-2.5 py-2 text-xs font-mono text-foreground whitespace-pre-wrap break-words select-text leading-relaxed">
        {uiErr.message}
      </pre>

      {(diag?.quickAction || onDiagnose) && (
        <div className="flex flex-wrap items-center gap-2">
          {renderQuickAction(diag?.quickAction)}
          {diag?.quickAction !== "runDiagnostics" && onDiagnose && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-background/80 shadow-none hover:bg-background"
              onClick={onDiagnose}
            >
              Diagnose
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
