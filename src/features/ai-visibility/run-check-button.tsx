"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import type { CheckCharge } from "@/lib/data/ai-visibility";
import { formatCents } from "@/lib/format";
import { runAiVisibilityNow } from "@/server/ai-visibility/actions";

/** How long the page keeps refreshing after a click, in case the check is not marked running yet. */
const WATCH_MS = 6 * 60_000;
const REFRESH_MS = 15_000;

/**
 * Runs the AI check now instead of waiting for Monday (admins only; DataForSEO
 * bills every check, so a warning names the charge first). While it runs the
 * page refreshes itself, so the results appear without a reload.
 */
export function RunCheckButton({
  running,
  lastFinishedAt,
  charge,
  disabled,
}: {
  running: boolean;
  /** When the newest check ended. A check that fails within seconds is never seen running; this moving ends the wait. */
  lastFinishedAt: string | null;
  charge: CheckCharge;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [watchUntil, setWatchUntil] = useState(0);
  const [seenRunning, setSeenRunning] = useState(false);
  const [finishedBefore, setFinishedBefore] = useState<string | null>(null);
  const finishedSince = watchUntil > 0 && lastFinishedAt !== null && lastFinishedAt !== finishedBefore;
  const watching = watchUntil > 0 && !(seenRunning && !running) && !finishedSince;
  const busy = running || pending || watching;

  if (running && watchUntil > 0 && !seenRunning) setSeenRunning(true);

  useEffect(() => {
    if (!running && !watching) return;
    const timer = setInterval(() => {
      if (!running && Date.now() > watchUntil) {
        setWatchUntil(0);
        return;
      }
      router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, watching, watchUntil, router]);

  function start() {
    setMessage(null);
    startTransition(async () => {
      const result = await runAiVisibilityNow();
      if (result.status === "error") {
        setMessage(result.message ?? "Could not start the check.");
        return;
      }
      setSeenRunning(false);
      setFinishedBefore(lastFinishedAt);
      setWatchUntil(Date.now() + WATCH_MS);
      router.refresh();
    });
  }

  const amount = charge.cost === null ? null : formatCents(charge.cost);

  return (
    <div className="flex items-center gap-2.5">
      <span className="hidden text-xs text-ink-quiet sm:inline" aria-live="polite">
        {message ?? (busy ? "Asking the AI tools, this takes up to two minutes…" : null)}
      </span>
      <Button variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={busy || disabled}>
        <RefreshCw className={busy ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />
        Run check now
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        warning
        title={amount ? `This will cost about ${amount} USD` : "This check costs money"}
        description={`Each check is paid from the ${charge.account}${amount ? `, and the last full check cost ${amount}` : ""}. It asks ${charge.tools === 1 ? "1 AI tool its question" : `${charge.tools} AI tools one question each`}. You are charged every time you run it.`}
        confirmLabel={amount ? `Run check for ${amount}` : "Run check"}
        onConfirm={start}
      />
    </div>
  );
}
