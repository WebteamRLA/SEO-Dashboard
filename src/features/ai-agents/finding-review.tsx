"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ExternalLink } from "@/components/data/external-link";
import { Button } from "@/components/ui/button";
import type { FindingState } from "@/lib/data/agents";
import { formatDate } from "@/lib/format";
import type { ActionResult } from "@/server/agents/broken-links/actions";

/** The review controls every agent's findings share: open → sent to Tasks, fixed or dismissed. */

export const FINDING_TABS: { value: FindingState; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "sent", label: "Sent to Tasks" },
  { value: "fixed", label: "Fixed" },
  { value: "dismissed", label: "Dismissed" },
];

export function countByState(findings: readonly { state: FindingState }[]): Record<FindingState, number> {
  const counts: Record<FindingState, number> = { open: 0, sent: 0, fixed: 0, dismissed: 0 };
  for (const finding of findings) counts[finding.state] += 1;
  return counts;
}

/** Runs a server action for one finding (or a group, under any key) and reports the result. */
export function useFindingAction() {
  const router = useRouter();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  function run(key: string, action: () => Promise<ActionResult>) {
    setPendingKey(key);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.status === "error") toast.error(result.message);
        else if (result.message) toast.success(result.message);
        router.refresh();
      } catch {
        toast.error("That did not work. Reload the page and try again.");
      } finally {
        setPendingKey(null);
      }
    });
  }
  return { pendingKey, run };
}

export function FindingActions({
  finding,
  canReview,
  busy,
  onSend,
  onFixed,
  onDismiss,
  onReopen,
}: {
  finding: { state: FindingState; teamworkUrl: string | null; updatedBy: string | null; resolvedAt: string | null };
  canReview: boolean;
  busy: boolean;
  onSend: () => void;
  onFixed: () => void;
  onDismiss: () => void;
  onReopen: () => void;
}) {
  if (finding.state === "open") {
    if (!canReview) return <span className="text-xs text-ink-quiet">Waiting for review</span>;
    return (
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button size="xs" onClick={onSend} disabled={busy}>
          Send to Tasks
        </Button>
        <Button size="xs" variant="outline" onClick={onFixed} disabled={busy}>
          Mark fixed
        </Button>
        <Button size="xs" variant="ghost" onClick={onDismiss} disabled={busy}>
          Dismiss
        </Button>
      </div>
    );
  }
  if (finding.state === "sent") {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {finding.teamworkUrl ? (
          <ExternalLink href={finding.teamworkUrl} className="text-xs font-semibold">
            Open task
          </ExternalLink>
        ) : null}
        {canReview ? (
          <Button size="xs" variant="outline" onClick={onFixed} disabled={busy}>
            Mark fixed
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-xs text-ink-quiet">
        {finding.updatedBy ? `${finding.updatedBy}, ` : finding.state === "fixed" ? "Agent, " : ""}
        {formatDate(finding.resolvedAt)}
      </span>
      {canReview ? (
        <Button size="xs" variant="ghost" onClick={onReopen} disabled={busy}>
          Reopen
        </Button>
      ) : null}
    </div>
  );
}
