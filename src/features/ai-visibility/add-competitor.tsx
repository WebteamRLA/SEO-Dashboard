"use client";

import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_COMPETITORS } from "@/lib/domain/ai-visibility";
import { addAiVisibilityCompetitor } from "@/server/ai-visibility/actions";

/**
 * The foot of the competitors panel: add a company whose mentions are counted
 * beside the brand's (the same list as /settings/ai-visibility, where aliases
 * and removals live). Nothing is asked here: the next check reads its answers
 * for the new name, so the table only gains a row once that check has run.
 */
export function AddCompetitor({ tracked, pending, canRun }: { tracked: number; pending: string[]; canRun: boolean }) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [saving, startSaving] = useTransition();
  const when = canRun ? "the next check (Monday, or Run check now)" : "the next weekly check";
  const full = tracked >= MAX_COMPETITORS;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    startSaving(async () => {
      const result = await addAiVisibilityCompetitor(name, domain);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setName("");
      setDomain("");
      toast.success(`Added ${result.name}. Answers are read for it in ${when}.`);
    });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
      <form onSubmit={save} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="competitor-name" className="sr-only">
          Competitor name
        </label>
        <Input
          id="competitor-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          placeholder="Competitor name, as answers write it"
          disabled={saving || full}
          className="sm:flex-1"
        />
        <label htmlFor="competitor-domain" className="sr-only">
          Competitor website (optional)
        </label>
        <Input
          id="competitor-domain"
          value={domain}
          onChange={(event) => setDomain(event.target.value)}
          maxLength={200}
          placeholder="their-site.com (optional)"
          disabled={saving || full}
          className="sm:w-56"
        />
        <Button type="submit" size="sm" className="h-9" disabled={saving || full || !name.trim()}>
          {saving ? "Adding…" : "Add competitor"}
        </Button>
      </form>

      {full ? (
        <p className="text-xs text-ink-quiet">
          {MAX_COMPETITORS} competitors are tracked, the most there is room for. Remove one in Settings › AI visibility to add another.
        </p>
      ) : null}

      {pending.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-ink-quiet">Not checked yet · answers are read for these in {when}</p>
          <ul className="flex flex-wrap gap-1.5">
            {pending.map((company) => (
              <li key={company} className="rounded-lg bg-surface-subtle px-3 py-1.5 text-[13px] font-medium text-ink">
                {company}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
