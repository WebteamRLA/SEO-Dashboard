"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import { GENERATED_QUESTION_COUNT } from "@/lib/domain/ai-visibility";
import { generateAiVisibilityQuestions } from "@/server/ai-visibility/actions";

/**
 * Drafts the buyer questions from the last 30 days of Search Console queries
 * (admins and managers; one AI call is billed, so a warning comes first). It
 * only saves them: no AI tool is asked anything until someone runs a check,
 * and every question can still be rewritten by hand below.
 */
export function GenerateQuestionsButton({ account, disabled }: { account: string; disabled?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);

  function generate() {
    startTransition(async () => {
      const result = await generateAiVisibilityQuestions();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${result.questions.length} questions drafted and saved. Nothing has been asked yet: run a check when you are happy with them.`);
      router.refresh();
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={pending || disabled}>
        <Sparkles className={pending ? "size-3.5 animate-pulse" : "size-3.5"} aria-hidden />
        {pending ? "Writing questions…" : "Generate questions"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Replace all ${GENERATED_QUESTION_COUNT} buyer questions?`}
        description={`Writes ${GENERATED_QUESTION_COUNT} new questions from the last 30 days of Search Console, replacing the ones you have. One AI call, paid from the ${account}. Nothing is asked until you run a check.`}
        confirmLabel="Generate questions"
        onConfirm={generate}
      />
    </>
  );
}
