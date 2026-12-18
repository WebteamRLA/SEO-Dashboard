"use client";

import { useState, useTransition, type FormEvent } from "react";
import { PencilLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AI_TOOL_LABEL, AI_TOOLS, MAX_QUESTION_CHARS, type AiToolId, type BuyerQuestion } from "@/lib/domain/ai-visibility";
import { setAiVisibilityQuestion } from "@/server/ai-visibility/actions";
import { ToolLogo } from "./tool-logo";

const nextCheck = (canRun: boolean) => (canRun ? "the next check (Monday, or Run check now)" : "the next weekly check");

/**
 * The Buyer questions panel's header button: opens a modal to change the one
 * question an AI tool is asked (the same list as /settings/ai-visibility).
 * Nothing is asked here: the question is checked by the next weekly run or
 * "Run check now".
 */
export function ChangeQuestionButton({ canRun }: { canRun: boolean }) {
  const [open, setOpen] = useState(false);
  const [tool, setTool] = useState<AiToolId>(AI_TOOLS[0].id);
  const [text, setText] = useState("");
  const [saving, startSaving] = useTransition();

  const changeOpen = (next: boolean) => {
    if (saving) return;
    setOpen(next);
    if (!next) setText("");
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || saving) return;
    startSaving(async () => {
      const result = await setAiVisibilityQuestion(tool, text);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setOpen(false);
      setText("");
      toast.success(`Saved. ${AI_TOOL_LABEL[tool]} is asked it in ${nextCheck(canRun)}.`);
    });
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <PencilLine className="size-3.5" aria-hidden />
        Change question
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={save} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Change question</DialogTitle>
              <DialogDescription>Replaces the question this AI tool is asked. It is asked in {nextCheck(canRun)}.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="buyer-question-tool">AI tool</Label>
              <select
                id="buyer-question-tool"
                value={tool}
                onChange={(event) => setTool(event.target.value as AiToolId)}
                disabled={saving}
                className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm text-ink outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
              >
                {AI_TOOLS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="buyer-question-text">New question</Label>
              <Textarea
                id="buyer-question-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={MAX_QUESTION_CHARS}
                placeholder={`Type a new question for ${AI_TOOL_LABEL[tool]} to replace its current one`}
                disabled={saving}
                rows={3}
                autoFocus
              />
            </div>
            <DialogFooter className="-mx-5 -mb-5 px-5">
              <Button type="button" variant="outline" size="sm" onClick={() => changeOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving || !text.trim()}>
                {saving ? "Saving…" : "Change question"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The panel's foot: questions changed since the last check, so they show before they are asked. */
export function PendingQuestions({ pending, canRun }: { pending: BuyerQuestion[]; canRun: boolean }) {
  if (pending.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 border-t border-line px-5 py-4">
      <p className="text-xs text-ink-quiet">Not checked yet · asked for the first time in {nextCheck(canRun)}</p>
      <ul className="flex flex-col gap-1">
        {pending.map((question) => (
          <li key={question.tool} className="flex items-center gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-[13px] font-medium text-ink">
            <ToolLogo tool={question.tool} size={12} labelled />“{question.text}”
          </li>
        ))}
      </ul>
    </div>
  );
}
