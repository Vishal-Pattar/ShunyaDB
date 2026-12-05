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
          className="border-b border-destructive/40 bg-destructive/15 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
        >
          <div className="flex items-center gap-2 text-destructive font-medium">
            <ShieldAlert className="size-3.5 shrink-0" />
            <span>
              PRODUCTION: <span className="font-mono">{session.connectionName}</span>
            </span>
            <Badge variant="destructive" className="font-mono uppercase text-[10px]">
              {session.isReadOnly ? "Read-Only Enforced" : "Writes Unlocked (Session)"}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            {session.isReadOnly ? (
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={isMutating}
                onClick={() => setConfirmOpen(true)}
              >
                <Unlock className="size-3" />
                Unlock Writes
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={isMutating}
                onClick={() => void onLockWrites(session.connectionId)}
              >
                <Lock className="size-3" />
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
        className="border-b border-amber-500/30 bg-amber-500/10 px-3 py-1 flex items-center justify-between text-xs shrink-0"
      >
        <span className="font-medium text-amber-500">
          STAGING: <span className="font-mono">{session.connectionName}</span>
        </span>
        <Badge variant="outline" className="font-mono uppercase text-[10px]">
          Read / Write
        </Badge>
      </div>
    );
  }

  return null;
}
