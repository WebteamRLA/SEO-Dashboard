"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_COMPETITORS } from "@/lib/domain/ai-visibility";
import { addAiVisibilityCompetitor } from "@/server/ai-visibility/actions";

const nextCheck = (canRun: boolean) => (canRun ? "the next check (Monday, or Run check now)" : "the next weekly check");

/**
 * The competitors panel's header button: opens a modal to add a company whose
 * mentions are counted beside the brand's (the same list as
 * /settings/ai-visibility, where aliases and removals live). Nothing is asked
 * here: the next check reads its answers for the new name, so the table only
 * gains a row once that check has run.
 */
export function AddCompetitorButton({ tracked, canRun }: { tracked: number; canRun: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [saving, startSaving] = useTransition();
  const full = tracked >= MAX_COMPETITORS;

  const changeOpen = (next: boolean) => {
    if (saving) return;
    setOpen(next);
    if (!next) {
      setName("");
      setDomain("");
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    startSaving(async () => {
      const result = await addAiVisibilityCompetitor(name, domain);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setOpen(false);
      setName("");
      setDomain("");
      toast.success(`Added ${result.name}. Answers are read for it in ${nextCheck(canRun)}.`);
    });
  };

  return (
    <>
      <Button
        size="sm"
        onClick={() => setOpen(true)}
        disabled={full}
        title={full ? `${MAX_COMPETITORS} competitors are tracked. Remove one in Settings › AI visibility to add another.` : undefined}
      >
        <Plus className="size-3.5" aria-hidden />
        Add competitor
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={save} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Add competitor</DialogTitle>
              <DialogDescription>Its mentions are counted beside yours. Answers are read for it in {nextCheck(canRun)}.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="competitor-name">Name</Label>
              <Input
                id="competitor-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                placeholder="As answers write it"
                disabled={saving}
                autoFocus
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="competitor-domain">
                Website <span className="font-normal text-ink-quiet">(optional)</span>
              </Label>
              <Input
                id="competitor-domain"
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                maxLength={200}
                placeholder="their-site.com"
                disabled={saving}
              />
            </div>
            <DialogFooter className="-mx-5 -mb-5 px-5">
              <Button type="button" variant="outline" size="sm" onClick={() => changeOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving || !name.trim()}>
                {saving ? "Adding…" : "Add competitor"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The panel's foot: competitors added since the last check, so they show before they get a row. */
export function PendingCompetitors({ pending, canRun }: { pending: string[]; canRun: boolean }) {
  if (pending.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 border-t border-line px-5 py-4">
      <p className="text-xs text-ink-quiet">Not checked yet · answers are read for these in {nextCheck(canRun)}</p>
      <ul className="flex flex-wrap gap-1.5">
        {pending.map((company) => (
          <li key={company} className="rounded-lg bg-surface-subtle px-3 py-1.5 text-[13px] font-medium text-ink">
            {company}
          </li>
        ))}
      </ul>
    </div>
  );
}
