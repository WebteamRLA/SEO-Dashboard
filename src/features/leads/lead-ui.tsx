"use client";

import {
  ArrowRightLeft,
  ExternalLink,
  MoreHorizontal,
  Upload,
  Trash2,
  Globe,
  KanbanSquare,
  List,
  Link2,
  Mail,
  MousePointerClick,
  Search,
  Share2,
  Sparkles,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { SegmentedControl } from "@/components/data/segmented-control";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuItem,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { useState } from "react";
import { LEAD_COLUMNS, leadColumn } from "@/lib/domain/lead-columns";
import { CURRENCY } from "@/lib/format";
import type { LeadSource, PipelineStage, StatusTone } from "@/lib/types";
import { STAGE_META } from "@/lib/domain/leads";
import { cn } from "@/lib/utils";

const SOURCE_ICON: Partial<Record<LeadSource, LucideIcon>> = {
  "Organic Search": Search,
  "AI Search": Sparkles,
  Referral: Link2,
  "Paid Search": MousePointerClick,
  Social: Share2,
  Direct: Globe,
  Email: Mail,
  Event: Presentation,
};

/**
 * The design's small source box in front of "Came from": an outlined icon for
 * a known channel, a grey dot when the channel is unknown. Decorative: the
 * source name always follows it as text.
 */
export function SourceIcon({ source, className }: { source: LeadSource; className?: string }) {
  const Icon = SOURCE_ICON[source];
  return Icon ? (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-input bg-card text-ink-body",
        className,
      )}
    >
      <Icon className="size-3" />
    </span>
  ) : (
    <span aria-hidden className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-tone-neutral-bg", className)}>
      <span className="size-1.5 rounded-full bg-[#9CA3AF]" />
    </span>
  );
}

const DOT_CLASS: Record<StatusTone, string> = {
  good: "bg-status-good",
  warning: "bg-status-warning",
  serious: "bg-status-serious",
  critical: "bg-status-critical",
  info: "bg-status-info",
  neutral: "bg-status-neutral",
};

/** The stage colour as a dot, for board column headers. The stage name sits beside it. */
export function StageDot({ stage }: { stage: PipelineStage }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT_CLASS[STAGE_META[stage].tone])} />;
}

const compactMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: CURRENCY,
  notation: "compact",
  maximumFractionDigits: 1,
});

/** `18000` becomes `$18K`. For KPI figures and card corners, not tables. */
export function formatMoneyShort(value: number): string {
  return compactMoney.format(value);
}

export function plural(count: number, word: string, pluralWord = `${word}s`): string {
  return `${count} ${count === 1 ? word : pluralWord}`;
}

/** The design's quiet text toggle at the right of the toolbar, e.g. "Show spam (3)". */
export function ToolbarTextButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-7 rounded-md px-2 text-xs font-medium whitespace-nowrap text-ink-body outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** "Clear filters": a blue text button that appears once any filter is set. */
export function ClearFiltersButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-9 rounded-lg px-2.5 text-[13px] font-medium whitespace-nowrap text-primary outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      Clear filters
    </button>
  );
}

/** A filter dropdown that is set reads as active: light blue, like the design. */
export const ACTIVE_FILTER_CLASS = "border-[#B3DBFF] bg-tone-info-bg font-semibold text-tone-info-fg";

/** List | Pipeline. Each view has its own route, so the options are links. */
export function LeadViewSwitch({ view }: { view: "list" | "pipeline" }) {
  return (
    <SegmentedControl
      label="Lead view"
      value={view}
      options={[
        { value: "list", label: "List", icon: List, href: "/leads" },
        { value: "pipeline", label: "Pipeline", icon: KanbanSquare, href: "/leads/pipeline" },
      ]}
    />
  );
}

/** A board column as a pill, in the column's own colour. */
export function ColumnPill({ columnId, className }: { columnId: string; className?: string }) {
  const column = leadColumn(columnId);
  return (
    <span
      className={cn(
        "inline-flex h-6 max-w-[220px] items-center gap-1.5 rounded-full bg-tone-neutral-bg px-2.5 text-xs font-semibold whitespace-nowrap text-ink-body",
        className,
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: column.color }} />
      <span className="truncate">{column.name}</span>
    </span>
  );
}

/**
 * "Move to": every board column, the current one checked. The keyboard and
 * touch way to move a lead; on the board, cards can also be dragged.
 */
export function MoveLeadMenu({
  leadName,
  columnId,
  onMove,
  variant = "button",
}: {
  leadName: string;
  columnId: string;
  onMove: (columnId: string) => void;
  /** "button": a labelled button showing the column. "icon": a small icon button, for cards. */
  variant?: "button" | "icon";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === "icon" ? (
          <button
            type="button"
            aria-label={`Move ${leadName} to another column`}
            className="relative z-10 -mt-0.5 -mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowRightLeft className="size-3.5" aria-hidden />
          </button>
        ) : (
          <Button variant="outline" size="sm" aria-label={`Move ${leadName}: now in ${leadColumn(columnId).name}`}>
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: leadColumn(columnId).color }} />
            {leadColumn(columnId).name}
            <ArrowRightLeft aria-hidden className="text-ink-quiet" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onClick={(event) => event.stopPropagation()}>
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={columnId} onValueChange={onMove}>
          {LEAD_COLUMNS.map((column) => (
            <DropdownMenuRadioItem key={column.id} value={column.id}>
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: column.color }} />
              {column.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A board card's ⋯ menu: move the lead to another column, or delete it from
 * Leads. Delete asks first; it removes the lead tag, and the submission stays
 * on the Submissions page.
 */
export function LeadCardMenu({
  leadName,
  columnId,
  teamworkUrl,
  onMove,
  onDelete,
  onAddToTeamwork,
}: {
  leadName: string;
  columnId: string;
  /** The lead's Teamwork card. Null when it has none yet. */
  teamworkUrl: string | null;
  onMove: (columnId: string) => void;
  /** Left out for deals made in Teamwork: deleting one there is for Teamwork itself. */
  onDelete?: () => void;
  onAddToTeamwork: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${leadName}`}
            className="relative z-10 -mt-0.5 -mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted data-[state=open]:text-ink"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" onClick={(event) => event.stopPropagation()}>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowRightLeft aria-hidden />
              Move to
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuRadioGroup value={columnId} onValueChange={onMove}>
                {LEAD_COLUMNS.map((column) => (
                  <DropdownMenuRadioItem key={column.id} value={column.id}>
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: column.color }} />
                    {column.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {teamworkUrl ? (
            <DropdownMenuItem asChild>
              <a href={teamworkUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden />
                Open in Teamwork
                <span className="sr-only"> (new tab)</span>
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={onAddToTeamwork}>
              <Upload aria-hidden />
              Add to Teamwork
            </DropdownMenuItem>
          )}
          {onDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                <Trash2 aria-hidden />
                Delete lead
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {onDelete ? (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Delete ${leadName} from Leads?`}
          description="The lead leaves the board and the Leads list, and its card is deleted from the Teamwork Pipeline board (Teamwork keeps it in its trash). The form submission stays on the Submissions page, where it can be tagged as a lead again."
          confirmLabel="Delete lead"
          onConfirm={onDelete}
        />
      ) : null}
    </>
  );
}
