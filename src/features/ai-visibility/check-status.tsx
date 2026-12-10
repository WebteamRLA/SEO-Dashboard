import { Info, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { AiVisibilityData } from "@/lib/data/ai-visibility";
import { AI_TOOL_LABEL } from "@/lib/domain/ai-visibility";
import { formatDateTime, formatDayShort } from "@/lib/format";

const formatList = (names: string[]) => new Intl.ListFormat("en-US").format(names);

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-line bg-card px-4 py-3 text-[13px] text-ink-body">
      {icon}
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/**
 * One line above the page when the weekly check needs attention: the check
 * not connected, a check running, the last check failed, or a tool that
 * did not answer.
 */
export function CheckStatus({ data }: { data: AiVisibilityData }) {
  const notices: ReactNode[] = [];
  if (!data.connected) {
    notices.push(
      <Notice key="setup" icon={<Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}>
        <span className="font-medium text-ink">The weekly AI check is not connected yet.</span> It asks ChatGPT, Perplexity, Claude, Gemini and
        Google AI one buyer question each through treg.to. Add TREG_TOKEN to turn it on.
        Visits from AI tools below are live from GA4 already.
      </Notice>,
    );
  }
  if (data.running) {
    notices.push(
      <Notice key="running" icon={<LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-tone-info-fg" aria-hidden />}>
        <span className="font-medium text-ink">A check is running.</span> Asking each AI tool its question takes up to two minutes.
      </Notice>,
    );
  }
  if (data.error) {
    notices.push(
      <Notice key="error" icon={<TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />}>
        <span className="font-medium text-ink">The check on {formatDateTime(data.error.at)} failed.</span> {data.error.message}
        {data.view.snapshot ? " The page shows the last check that worked." : ""}
      </Notice>,
    );
  }
  for (const gap of data.view.gaps) {
    notices.push(
      <Notice key={`gap-${gap.tools[0]}`} icon={<TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />}>
        <span className="font-medium text-ink">{formatList(gap.tools.map((tool) => AI_TOOL_LABEL[tool]))}</span> did not answer in the check on show
        {data.view.snapshot ? ` (${formatDayShort(data.view.snapshot.date)})` : ""}. {gap.error}
      </Notice>,
    );
  }
  return notices.length > 0 ? <div className="flex flex-col gap-2">{notices}</div> : null;
}
