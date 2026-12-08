import { Lock, Unlock } from "lucide-react";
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
 * slim 32px hanging tag flush with the top of the window (extending over
 * the top line) with rounded bottom corners (emerald = locked/safe,
 * matching the top line). Clicking toggles unlock.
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
  // red = prod writes unlocked (danger), amber = staging caution. The sheen
  // gradient + inset highlight + soft drop shadow give the tag its material.
  const segmentSheen =
    "bg-[linear-gradient(180deg,rgba(255,255,255,0.16),transparent_55%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_20px_-6px_rgba(0,0,0,0.35)]";
  const segmentClass = `${
    isReadOnly
      ? "bg-emerald-700 text-white"
      : isProd
        ? "bg-destructive text-destructive-foreground"
        : "bg-amber-500 text-amber-950"
  } ${segmentSheen}`;

  const segment = (
    <span
      className={`flex h-full w-full items-center gap-1 rounded-b-lg px-3 text-[10px] font-semibold whitespace-nowrap uppercase tracking-[0.05em] transition-colors duration-300 ${segmentClass}`}
    >
      {isReadOnly ? <Lock className="size-3 shrink-0" /> : <Unlock className="size-3 shrink-0" />}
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
        className="flex h-[32px] -mt-[3px] items-center self-start rounded-t-none rounded-b-lg px-0 hover:brightness-105"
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
        className="flex h-[32px] -mt-[3px] items-center self-start rounded-t-none rounded-b-lg px-0 hover:brightness-105"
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
        className="flex h-[32px] -mt-[3px] items-center self-start"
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
