import { Lock, ShieldAlert, Unlock } from "lucide-react";
import { useState } from "react";
import type { SessionSafetyState } from "@/bindings";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ProdSafetyBannerProps {
  session: SessionSafetyState;
  onUnlockWrites: (connectionId: string) => Promise<void>;
  onLockWrites: (connectionId: string) => Promise<void>;
  isMutating: boolean;
}

export function ProdSafetyBanner({
  session,
  onUnlockWrites,
  onLockWrites,
  isMutating,
}: ProdSafetyBannerProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (session.environment === "prod") {
    return (
      <>
        <div
          role="status"
          className="border-b-2 border-destructive/60 bg-destructive/15 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm shrink-0"
        >
          <div className="flex items-center gap-2 text-destructive font-medium">
            <ShieldAlert className="size-5 shrink-0" />
            <span>
              PRODUCTION: <span className="font-mono">{session.connectionName}</span>
            </span>
            <Badge variant="destructive" className="font-mono uppercase text-xs px-2 py-1">
              {session.isReadOnly ? "Read-Only Enforced" : "Writes Unlocked (Session)"}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            {session.isReadOnly ? (
              <Button
                size="sm"
                variant="outline"
                className="h-9 px-3 text-sm"
                disabled={isMutating}
                onClick={() => setConfirmOpen(true)}
              >
                <Unlock data-icon="inline-start" />
                Unlock Writes
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-9 px-3 text-sm"
                disabled={isMutating}
                onClick={() => void onLockWrites(session.connectionId)}
              >
                <Lock data-icon="inline-start" />
                Re-lock Read-Only
              </Button>
            )}
          </div>
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-destructive">
                Unlock Production Writes?
              </AlertDialogTitle>
              <AlertDialogDescription>
                You are about to allow write statements on{" "}
                <span className="font-mono font-semibold">{session.connectionName}</span> for this
                session. Destructive statements will still require explicit confirmation.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isMutating}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={isMutating}
                onClick={async () => {
                  await onUnlockWrites(session.connectionId);
                  setConfirmOpen(false);
                }}
              >
                Confirm Unlock
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }

  if (session.environment === "staging") {
    return (
      <div
        role="status"
        className="border-b border-amber-500/50 bg-amber-500/10 px-4 py-2 flex items-center justify-between text-sm shrink-0"
      >
        <span className="font-medium text-amber-500">
          STAGING: <span className="font-mono">{session.connectionName}</span>
        </span>
        <Badge variant="outline" className="font-mono uppercase text-xs px-2 py-1">
          Read / Write
        </Badge>
      </div>
    );
  }

  return null;
}
