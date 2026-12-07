import { AI_TOOL_LABEL, type AiToolId } from "@/lib/domain/ai-visibility";
import { cn } from "@/lib/utils";

/**
 * An AI tool's mark (public/ai-tools/*.svg) on a small white tile, so the dark
 * marks stay visible in dark mode. Decorative unless `labelled`: the tool's name
 * is always written next to it or given as the cell's label.
 */
export function ToolLogo({ tool, size = 14, labelled = false, className }: { tool: AiToolId; size?: number; labelled?: boolean; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[5px] border border-line bg-white", className)}
      style={{ width: size + 8, height: size + 8 }}
      role={labelled ? "img" : undefined}
      aria-label={labelled ? AI_TOOL_LABEL[tool] : undefined}
      aria-hidden={labelled ? undefined : true}
      title={labelled ? AI_TOOL_LABEL[tool] : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVGs, no optimisation needed */}
      <img src={`/ai-tools/${tool}.svg`} alt="" width={size} height={size} className="block" />
    </span>
  );
}
