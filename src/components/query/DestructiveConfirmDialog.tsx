import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface DestructiveConfirmDialogProps {
  open: boolean;
  statementPreview: string;
  isExecuting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DestructiveConfirmDialog({
  open,
  statementPreview,
  isExecuting,
  onCancel,
  onConfirm,
}: DestructiveConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            Confirm Destructive Operation
          </AlertDialogTitle>
          <AlertDialogDescription>
            This statement can permanently delete or overwrite data (DROP, TRUNCATE, DELETE/UPDATE
            without WHERE, or Mongo deleteMany/drop).
          </AlertDialogDescription>
        </AlertDialogHeader>

        <pre className="rounded-md border border-border bg-muted/50 p-3 text-xs font-mono max-h-36 overflow-auto whitespace-pre-wrap">
          {statementPreview}
        </pre>

        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel} disabled={isExecuting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction disabled={isExecuting} variant="destructive" onClick={onConfirm}>
            {isExecuting ? "Executing..." : "Execute Destructive Statement"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
