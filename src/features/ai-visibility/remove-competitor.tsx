"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { removeAiVisibilityCompetitor } from "@/server/ai-visibility/actions";

/**
 * Takes one competitor off the list, from its own row. Checks already stored
 * keep it, so the row stays until the next check is run; the table of an older
 * check still shows it.
 */
export function RemoveCompetitor({ name }: { name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [removing, startRemoving] = useTransition();

  const remove = () =>
    startRemoving(async () => {
      const result = await removeAiVisibilityCompetitor(name);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${result.name} removed. It is left out from the next check on.`);
    });

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setConfirming(true);
        }}
        disabled={removing}
        title={`Stop tracking ${name}`}
        className="rounded p-0.5 text-ink-quiet opacity-0 outline-none transition-opacity group-hover:opacity-100 hover:text-tone-critical-fg focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <X className="size-3.5" aria-hidden />
        <span className="sr-only">Stop tracking {name}</span>
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        warning
        title={`Stop tracking ${name}?`}
        description="Answers are no longer read for it from the next check on. Checks already stored keep it, so this row stays until you run a check."
        confirmLabel="Remove"
        onConfirm={remove}
      />
    </>
  );
}
