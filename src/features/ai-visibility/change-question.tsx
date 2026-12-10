"use client";

import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AI_TOOL_LABEL, AI_TOOLS, MAX_QUESTION_CHARS, type AiToolId, type BuyerQuestion } from "@/lib/domain/ai-visibility";
import { setAiVisibilityQuestion } from "@/server/ai-visibility/actions";
import { ToolLogo } from "./tool-logo";

/**
 * The foot of the Buyer questions panel: change the one question an AI tool is
 * asked (the same list as /settings/ai-visibility) and see the changes the next
 * check will pick up. Nothing is asked here: the question is checked by the
 * next weekly run or "Run check now".
 */
export function ChangeQuestion({ pending, canRun }: { pending: BuyerQuestion[]; canRun: boolean }) {
  const [tool, setTool] = useState<AiToolId>(AI_TOOLS[0].id);
  const [text, setText] = useState("");
  const [saving, startSaving] = useTransition();
  const when = canRun ? "the next check (Monday, or Run check now)" : "the next weekly check";

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || saving) return;
    startSaving(async () => {
      const result = await setAiVisibilityQuestion(tool, text);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setText("");
      toast.success(`Saved. ${AI_TOOL_LABEL[tool]} is asked it in ${when}.`);
    });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
      <form onSubmit={save} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="buyer-question-tool" className="sr-only">
          AI tool
        </label>
        <select
          id="buyer-question-tool"
          value={tool}
          onChange={(event) => setTool(event.target.value as AiToolId)}
          disabled={saving}
          className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm text-ink outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 sm:w-36 dark:bg-input/30"
        >
          {AI_TOOLS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <label htmlFor="buyer-question-text" className="sr-only">
          New question for {AI_TOOL_LABEL[tool]}
        </label>
        <Input
          id="buyer-question-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_QUESTION_CHARS}
          placeholder={`Type a new question for ${AI_TOOL_LABEL[tool]} to replace its current one`}
          disabled={saving}
          className="sm:flex-1"
        />
        <Button type="submit" size="sm" className="h-9" disabled={saving || !text.trim()}>
          {saving ? "Saving…" : "Change question"}
        </Button>
      </form>

      {pending.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-ink-quiet">Not checked yet · asked for the first time in {when}</p>
          <ul className="flex flex-col gap-1">
            {pending.map((question) => (
              <li key={question.tool} className="flex items-center gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-[13px] font-medium text-ink">
                <ToolLogo tool={question.tool} size={12} labelled />“{question.text}”
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
