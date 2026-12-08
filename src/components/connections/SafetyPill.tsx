import { type ReactNode, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface SafetyPillProps {
  session: SessionSafetyState;
  onUnlockWrites: (connectionId: string) => Promise<void>;
  onLockWrites: (connectionId: string) => Promise<void>;
  isMutating: boolean;
}

/**
 * Top-right corner segment (see ADR 0006), inspired by the AWS account-color
 * segment but displaying access state instead of an account identity: a
 * slim hanging tag flush with the top of the window (extending over the
 * top line), sized like the AWS account segment: flat state color spanning
 * ~half the header height (24px below the line), elliptical continuous
 * bottom corners (10px x 6px). Clicking toggles unlock.
 */
export function SafetyPill({ session, onUnlockWrites, onLockWrites, isMutating }: SafetyPillProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isProd = session.environment === "prod";
  const isStaging = session.environment === "staging";
  const { isReadOnly } = session;

  if (!isProd && !isStaging && !isReadOnly) return null;

  const segmentLabel = isReadOnly
    ? isProd
      ? "Prod · Read-only"
      : "Read-only"
    : isProd
      ? "Prod · Writes on"
      : "Staging";
  // State colors (same on the top line in App.tsx): emerald = locked/safe,
  // red = prod writes unlocked (danger), amber = staging caution. Flat fills,
  // matching the matte AWS account segment.
  const segmentClass = isReadOnly
    ? "bg-emerald-700 text-white"
    : isProd
      ? "bg-destructive text-destructive-foreground"
      : "bg-amber-500 text-amber-950";

  const segment = (
    <span
      className={`flex h-full w-full items-center px-3.5 text-[11px] font-semibold whitespace-nowrap uppercase tracking-[0.04em] transition-colors duration-300 [border-radius:0_0_10px_10px/0_0_6px_6px] ${segmentClass}`}
    >
      {segmentLabel}
    </span>
  );

  let pill: ReactNode;
  let tooltip: string;

  if (isReadOnly) {
    tooltip = isProd
      ? "Production · read-only. Writes are blocked in Rust until you unlock this session."
      : "Read-only session. Click to unlock writes.";
    pill = (
      <Button
        type="button"
        variant="ghost"
        disabled={isMutating}
        onClick={() => setConfirmOpen(true)}
        aria-label={`Unlock writes for ${session.connectionName} (currently read-only${isProd ? ", production" : ""})`}
        className="flex h-[27px] -mt-[3px] items-center self-start px-0 transition hover:brightness-105 [border-radius:0_0_10px_10px/0_0_6px_6px]"
      >
        {segment}
      </Button>
    );
  } else if (isProd) {
    tooltip = "Writes unlocked on production for this session. Click to re-lock.";
    pill = (
      <Button
        type="button"
        variant="ghost"
        disabled={isMutating}
        onClick={() => void onLockWrites(session.connectionId)}
        aria-label={`Re-lock ${session.connectionName} to read-only (production writes currently unlocked)`}
        className="flex h-[27px] -mt-[3px] items-center self-start px-0 transition hover:brightness-105 [border-radius:0_0_10px_10px/0_0_6px_6px]"
      >
        {segment}
      </Button>
    );
  } else {
    tooltip = "Staging · read/write enabled.";
    pill = (
      <span
        role="status"
        aria-label={`${session.connectionName}, staging, read/write enabled`}
        className="flex h-[27px] -mt-[3px] items-center self-start"
      >
        {segment}
      </span>
    );
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{pill}</TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive">
              Unlock {isProd ? "Production" : "Session"} Writes?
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
