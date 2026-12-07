"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/data/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_COMPETITORS, MAX_QUESTION_CHARS, MAX_QUESTIONS, type AiVisibilityConfig } from "@/lib/domain/ai-visibility";
import { saveAiVisibilitySettings } from "@/server/ai-visibility/actions";

interface CompanyDraft {
  key: string;
  name: string;
  aliases: string;
  domain: string;
}
interface QuestionDraft {
  key: string;
  text: string;
  topic: string;
}

/** Keys come from the row's place in the saved settings, so the server and the browser render the same ids. */
const toCompany = (company: AiVisibilityConfig["brand"], key: string): CompanyDraft => ({
  key,
  name: company.name,
  aliases: company.aliases.join(", "),
  domain: company.domain ?? "",
});
const fromCompany = (draft: CompanyDraft) => ({
  name: draft.name,
  aliases: draft.aliases.split(",").map((alias) => alias.trim()).filter(Boolean),
  domain: draft.domain,
});

function CompanyFields({
  draft,
  onChange,
  disabled,
  idPrefix,
  hint,
}: {
  draft: CompanyDraft;
  onChange: (draft: CompanyDraft) => void;
  disabled: boolean;
  idPrefix: string;
  hint?: string;
}) {
  return (
    <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input id={`${idPrefix}-name`} value={draft.name} disabled={disabled} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-aliases`}>Other names, comma separated</Label>
        <Input
          id={`${idPrefix}-aliases`}
          value={draft.aliases}
          disabled={disabled}
          placeholder={hint}
          onChange={(e) => onChange({ ...draft, aliases: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-domain`}>Website</Label>
        <Input
          id={`${idPrefix}-domain`}
          value={draft.domain}
          disabled={disabled}
          placeholder="example.com"
          onChange={(e) => onChange({ ...draft, domain: e.target.value })}
        />
      </div>
    </div>
  );
}

/**
 * Settings › AI visibility: the company the check looks for, the competitors
 * it compares with, and the buyer questions it asks each week. Past checks keep
 * the questions they asked; a reworded question starts a fresh history.
 */
export function AiVisibilitySettings({ initial, custom, canEdit }: { initial: AiVisibilityConfig; custom: boolean; canEdit: boolean }) {
  const start = useMemo(
    () => ({
      brand: toCompany(initial.brand, "brand"),
      competitors: initial.competitors.map((company, i) => toCompany(company, `c${i}`)),
      questions: initial.questions.map((question, i) => ({ key: `q${i}`, text: question.text, topic: question.topic })),
    }),
    [initial],
  );
  const [brand, setBrand] = useState<CompanyDraft>(start.brand);
  const [competitors, setCompetitors] = useState<CompanyDraft[]>(start.competitors);
  const [questions, setQuestions] = useState<QuestionDraft[]>(start.questions);
  const [dirty, setDirty] = useState(false);
  /** Rows added in the browser only, so their keys never meet a server render. */
  const added = useRef(0);
  const newKey = () => `n${added.current++}`;
  const [saving, startSaving] = useTransition();
  const disabled = !canEdit || saving;
  const topics = [...new Set(questions.map((question) => question.topic.trim()).filter(Boolean))];

  const touch = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setDirty(true);
  };

  function save() {
    startSaving(async () => {
      const result = await saveAiVisibilitySettings({
        brand: fromCompany(brand),
        competitors: competitors.map(fromCompany),
        questions: questions.map((question) => ({ text: question.text, topic: question.topic })),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setDirty(false);
      toast.success(`Saved. The next check asks ${result.questions} ${result.questions === 1 ? "question" : "questions"}.`);
    });
  }

  function reset() {
    setBrand(start.brand);
    setCompetitors(start.competitors);
    setQuestions(start.questions);
    setDirty(false);
  }

  const footer = canEdit ? (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={reset} disabled={!dirty || saving}>
        Undo changes
      </Button>
      <Button size="sm" onClick={save} disabled={!dirty || saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Your company"
        description={`The name the weekly check looks for in each AI answer, and the site whose pages count as cited.${custom ? "" : " These are the starting settings: nobody has saved changes yet."}`}
        actions={footer}
      >
        <CompanyFields draft={brand} onChange={touch(setBrand)} disabled={disabled} idPrefix="brand" />
      </Panel>

      <Panel
        title="Competitors"
        description={`Up to ${MAX_COMPETITORS} companies to compare with. One-word names only count when written with the same capitals, so "Directive" is not matched in an ordinary sentence.`}
        actions={
          canEdit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled || competitors.length >= MAX_COMPETITORS}
              onClick={() => touch(setCompetitors)([...competitors, { key: newKey(), name: "", aliases: "", domain: "" }])}
            >
              <Plus className="size-3.5" aria-hidden />
              Add competitor
            </Button>
          ) : null
        }
      >
        <div className="flex flex-col gap-4">
          {competitors.length === 0 ? <p className="text-[13px] text-ink-quiet">No competitors yet.</p> : null}
          {competitors.map((company, index) => (
            <div key={company.key} className="flex items-end gap-2 border-t border-line-soft pt-4 first:border-t-0 first:pt-0">
              <CompanyFields
                draft={company}
                idPrefix={`competitor-${company.key}`}
                disabled={disabled}
                onChange={(draft) => touch(setCompetitors)(competitors.map((item, i) => (i === index ? draft : item)))}
              />
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${company.name || "competitor"}`}
                  disabled={disabled}
                  onClick={() => touch(setCompetitors)(competitors.filter((_, i) => i !== index))}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </Panel>

      <Panel
        flush
        title={`Buyer questions (${questions.length})`}
        description="What a buyer would type into an AI tool when looking for an agency like yours. Each is asked of all five tools every Monday. Rewording a question starts its history again."
        actions={
          canEdit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled || questions.length >= MAX_QUESTIONS}
              onClick={() => touch(setQuestions)([...questions, { key: newKey(), text: "", topic: topics[0] ?? "Agencies" }])}
            >
              <Plus className="size-3.5" aria-hidden />
              Add question
            </Button>
          ) : null
        }
      >
        <datalist id="ai-question-topics">
          {topics.map((topic) => (
            <option key={topic} value={topic} />
          ))}
        </datalist>
        <ol className="flex flex-col">
          {questions.map((question, index) => (
            <li key={question.key} className="flex items-center gap-2 border-t border-line-soft px-5 py-2 first:border-t-0">
              <span className="w-6 shrink-0 text-right text-xs text-ink-quiet tabular-nums">{index + 1}</span>
              <Input
                aria-label={`Question ${index + 1}`}
                value={question.text}
                maxLength={MAX_QUESTION_CHARS}
                disabled={disabled}
                className="flex-1"
                onChange={(e) => touch(setQuestions)(questions.map((item, i) => (i === index ? { ...item, text: e.target.value } : item)))}
              />
              <Input
                aria-label={`Topic of question ${index + 1}`}
                list="ai-question-topics"
                value={question.topic}
                disabled={disabled}
                className="w-32 shrink-0 sm:w-40"
                onChange={(e) => touch(setQuestions)(questions.map((item, i) => (i === index ? { ...item, topic: e.target.value } : item)))}
              />
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove question ${index + 1}`}
                  disabled={disabled}
                  onClick={() => touch(setQuestions)(questions.filter((_, i) => i !== index))}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
        {canEdit ? <div className="flex justify-end border-t border-line px-5 py-3">{footer}</div> : null}
      </Panel>
    </div>
  );
}
