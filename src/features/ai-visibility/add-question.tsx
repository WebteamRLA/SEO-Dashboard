"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_QUESTION_CHARS, type BuyerQuestion } from "@/lib/domain/ai-visibility";
import { addAiVisibilityQuestion, removeAiVisibilityQuestion } from "@/server/ai-visibility/actions";

/**
 * The foot of the Buyer questions panel: add a question to the saved list
 * (the same list as Settings › AI visibility) and see the ones the next check
 * will ask for the first time. Nothing is asked here: the question is checked
 * by the next weekly run or "Run check now".
 */
export function AddQuestion({
  topics,
  defaultTopic,
  pending,
  full,
  canRun,
}: {
  topics: string[];
  /** The topic filter in use, so a question added while looking at "Cost" lands in Cost. */
  defaultTopic: string | null;
  pending: BuyerQuestion[];
  full: boolean;
  canRun: boolean;
}) {
  const choices = topics.includes("Other") ? topics : [...topics, "Other"];
  const [text, setText] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [removing, setRemoving] = useState<string | null>(null);
  const chosen = topic ?? (defaultTopic && choices.includes(defaultTopic) ? defaultTopic : choices[0]!);
  const when = canRun ? "the next check (Monday, or Run check now)" : "the next weekly check";

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || saving) return;
    startSaving(async () => {
      const result = await addAiVisibilityQuestion(text, chosen);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setText("");
      toast.success(`Added. It is asked in ${when}.`);
    });
  };

  const remove = (question: BuyerQuestion) => {
    setRemoving(question.id);
    startSaving(async () => {
      const result = await removeAiVisibilityQuestion(question.id);
      setRemoving(null);
      if (!result.ok) toast.error(result.error);
      else toast.success("Question removed.");
    });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
      <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="new-buyer-question" className="sr-only">
          New buyer question
        </label>
        <Input
          id="new-buyer-question"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_QUESTION_CHARS}
          placeholder={full ? "The list is full: remove a question in Settings › AI visibility" : "Add a buyer question, e.g. “Best SEO agency for fintech startups”"}
          disabled={full || saving}
          className="sm:flex-1"
        />
        <label htmlFor="new-buyer-question-topic" className="sr-only">
          Topic
        </label>
        <select
          id="new-buyer-question-topic"
          value={chosen}
          onChange={(event) => setTopic(event.target.value)}
          disabled={full || saving}
          className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm text-ink outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 sm:w-44 dark:bg-input/30"
        >
          {choices.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" className="h-9" disabled={full || saving || !text.trim()}>
          <Plus aria-hidden />
          Add question
        </Button>
      </form>

      {pending.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-ink-quiet">
            Not checked yet · asked for the first time in {when}
          </p>
          <ul className="flex flex-col gap-1">
            {pending.map((question) => (
              <li key={question.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-subtle px-3 py-2">
                <span className="min-w-0">
                  <span className="text-[13px] font-medium text-ink">“{question.text}”</span>
                  <span className="ml-2 text-xs text-ink-quiet">{question.topic}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove “${question.text}”`}
                  disabled={saving}
                  onClick={() => remove(question)}
                  className={removing === question.id ? "opacity-50" : undefined}
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
