"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/server/agents/broken-links/actions";

/** How long the page keeps refreshing after a click, in case the run is not marked running yet. */
const WATCH_MS = 6 * 60_000;
const REFRESH_MS = 15_000;

/**
 * Starts an agent now (admins only). By default the run goes on after the
 * click, and the page refreshes itself until the results are in. With `quick`,
 * the click waits for the run to finish.
 */
export function RunAgentButton({ running, start: startRun, quick = false }: { running: boolean; start: () => Promise<ActionResult>; quick?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [watchUntil, setWatchUntil] = useState(0);
  const [seenRunning, setSeenRunning] = useState(false);
  const watching = watchUntil > 0 && !(seenRunning && !running);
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
      const result = await startRun().catch((): ActionResult => ({ status: "error", message: "The agent could not be started." }));
      if (result.status === "error") {
        setMessage(result.message);
        return;
      }
      if (quick) {
        setMessage(result.message ?? null);
        return;
      }
      setSeenRunning(false);
      setWatchUntil(Date.now() + WATCH_MS);
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-2.5">
      <span className="hidden text-xs text-ink-quiet sm:inline" aria-live="polite">
        {message ?? (busy ? (quick ? "Running…" : "Running, this takes about three minutes…") : null)}
      </span>
      <Button variant="outline" size="sm" onClick={start} disabled={busy}>
        <Play className={busy ? "size-3.5 animate-pulse" : "size-3.5"} aria-hidden />
        Run now
      </Button>
    </div>
  );
}
