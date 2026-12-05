import { Lock, ShieldAlert, Unlock } from "lucide-react";
import { useState } from "react";
import type { SessionSafetyState } from "@/bindings";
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
  const [confirmingUnlock, setConfirmingUnlock] = useState(false);

  if (session.environment === "prod") {
    return (
      <div
        role="status"
        className="border-b border-destructive/40 bg-destructive/15 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 text-destructive font-medium">
          <ShieldAlert className="size-4 shrink-0" />
          <span>
            PRODUCTION: <span className="font-mono">{session.connectionName}</span>
          </span>
          <Badge variant="destructive" className="font-mono uppercase">
            {session.isReadOnly ? "Read-Only Enforced" : "Writes Unlocked (Session)"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {session.isReadOnly ? (
            confirmingUnlock ? (
              <div className="flex items-center gap-2">
                <span className="text-foreground">Allow writes for this session?</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setConfirmingUnlock(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={isMutating}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={async () => {
                    await onUnlockWrites(session.connectionId);
                    setConfirmingUnlock(false);
                  }}
                >
                  <Unlock className="size-3.5" />
                  Confirm Unlock
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={isMutating}
                onClick={() => setConfirmingUnlock(true)}
              >
                <Unlock className="size-3.5" />
                Unlock Writes
              </Button>
            )
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={isMutating}
              onClick={() => void onLockWrites(session.connectionId)}
            >
              <Lock className="size-3.5" />
              Re-lock Read-Only
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (session.environment === "staging") {
    return (
      <div
        role="status"
        className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 flex items-center justify-between text-xs"
      >
        <span className="font-medium text-amber-600 dark:text-amber-400">
          STAGING: <span className="font-mono">{session.connectionName}</span>
        </span>
        <Badge variant="outline" className="font-mono uppercase">
          Read / Write
        </Badge>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 flex items-center justify-between text-xs"
    >
      <span className="font-medium text-emerald-700 dark:text-emerald-400">
        DEV: <span className="font-mono">{session.connectionName}</span>
      </span>
      <Badge variant="outline" className="font-mono uppercase">
        Read / Write
      </Badge>
    </div>
  );
}
