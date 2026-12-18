import {
  Bot,
  ChartNoAxesColumn,
  CircleDollarSign,
  FileInput,
  MousePointerClick,
  FileText,
  Filter,
  House,
  Inbox,
  Map,
  Settings,
  Sparkles,
  SquareActivity,
  SquareCheck,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { REVENUE_TRAFFIC_OPTIONS, type TrafficOption } from "@/lib/traffic-segment";
import type { Phase } from "@/lib/types";

export interface NavItem {
  label: string;
  href: string;
  /** Shorter name for the section tab bar, when the page shows one. */
  tabLabel?: string;
  /** Shown as a chip for pages not yet delivered. P1 pages carry none. */
  phase?: Phase;
  /** The topbar date range filter applies to this page. */
  periodScoped?: boolean;
  /** The topbar traffic filter applies to this page: true offers every segment, a list only those. */
  trafficScoped?: boolean | readonly TrafficOption[];
}

/** The sidebar sections. The footer section is pinned to the bottom of the sidebar. */
export type NavSection = "main" | "performance" | "outcomes" | "management" | "reports" | "footer";

export const NAV_SECTION_LABEL: Partial<Record<NavSection, string>> = {
  performance: "Performance",
  outcomes: "Business outcomes",
  management: "SEO management",
};

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  section: NavSection;
  /**
   * The routes this sidebar link owns. The first is where the link goes. With
   * `tabs`, the pages render a tab bar so every route stays one click away.
   */
  items: NavItem[];
  tabs?: boolean;
  /** Chip on the sidebar link itself, for a section that is not delivered yet. */
  phase?: Phase;
}

export const NAVIGATION: NavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    icon: House,
    section: "main",
    items: [{ label: "Overview", href: "/overview", periodScoped: true }],
  },
  {
    id: "search",
    label: "Search Performance",
    icon: TrendingUp,
    section: "performance",
    items: [{ label: "Search Performance", href: "/traffic-seo/search-performance", periodScoped: true }],
  },
  {
    id: "ai-visibility",
    label: "AI Visibility",
    icon: Sparkles,
    section: "performance",
    // Whether AI tools recommend the agency (weekly DataForSEO check) and visits they send (GA4).
    items: [{ label: "AI visibility", href: "/ai-visibility", periodScoped: true }],
  },
  {
    id: "traffic",
    label: "Organic Traffic",
    icon: ChartNoAxesColumn,
    section: "performance",
    // One page, as in the design: no Visitors / Behavior / Social tabs.
    items: [{ label: "Traffic", href: "/traffic-seo", periodScoped: true }],
  },
  {
    id: "events",
    label: "Events",
    icon: MousePointerClick,
    section: "performance",
    // What visitors did on the site, from GA4: form submissions, clicks, video plays.
    items: [{ label: "Events", href: "/events", periodScoped: true, trafficScoped: true }],
  },
  {
    id: "conversion",
    label: "Organic Conversions",
    icon: Filter,
    section: "performance",
    // How visits turn into enquiries, leads and won deals.
    items: [{ label: "Conversion", href: "/conversion", periodScoped: true }],
  },
  {
    id: "submissions",
    label: "Form Submissions",
    icon: FileInput,
    section: "outcomes",
    // Every form sent from the website, before any of it becomes a lead.
    items: [{ label: "Submissions", href: "/submissions", periodScoped: true }],
  },
  {
    id: "leads",
    label: "Leads",
    icon: Inbox,
    section: "outcomes",
    // Website submissions tagged as leads. List and Pipeline switch with a toggle inside the page.
    items: [
      { label: "Lead Inbox", tabLabel: "List", href: "/leads", periodScoped: true },
      { label: "Lead Pipeline", tabLabel: "Pipeline", href: "/leads/pipeline", periodScoped: true },
    ],
  },
  {
    id: "revenue",
    label: "Revenue",
    icon: CircleDollarSign,
    section: "outcomes",
    items: [{ label: "Revenue Overview", href: "/revenue", periodScoped: true, trafficScoped: REVENUE_TRAFFIC_OPTIONS }],
  },
  {
    id: "site-health",
    label: "Site Health",
    icon: SquareActivity,
    section: "management",
    // One page, as in the design: speed, indexing and the weekly site check.
    items: [{ label: "Site health", href: "/site-health" }],
  },
  {
    id: "work",
    label: "Tasks",
    icon: SquareCheck,
    section: "management",
    items: [{ label: "Monthly Work Tracker", href: "/work", periodScoped: true }],
  },
  {
    id: "roadmap",
    label: "Roadmap",
    icon: Map,
    section: "management",
    items: [{ label: "Strategy Roadmap", href: "/roadmap" }],
  },
  {
    id: "ai-agents",
    label: "AI Agents",
    icon: Bot,
    section: "management",
    // No group badge: some agents are live; the planned ones carry their own.
    // Each agent opens from its card on the overview page.
    items: [
      { label: "AI Agents Overview", href: "/ai-agents" },
      { label: "Broken Link Agent", href: "/ai-agents/broken-link" },
      { label: "SEO Title & Meta Agent", href: "/ai-agents/meta-tags" },
      { label: "Keyword Density Agent", href: "/ai-agents/keyword-density", phase: "P3" },
      { label: "Keyword Rank Agent", href: "/ai-agents/search-console", phase: "P3" },
      { label: "Content Agent", href: "/ai-agents/content", phase: "P3" },
      { label: "Form Test Agent", href: "/ai-agents/form-test", phase: "P3" },
      { label: "Lead Filter Agent", href: "/ai-agents/lead-filter", phase: "P3" },
      { label: "Report Agent", href: "/ai-agents/report", phase: "P3" },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: FileText,
    section: "reports",
    items: [{ label: "Monthly Reports", href: "/reports", periodScoped: true }],
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    section: "footer",
    tabs: true,
    items: [
      { label: "Team & Access", tabLabel: "Team", href: "/settings/team" },
      { label: "Integrations", href: "/settings/integrations" },
      { label: "Notifications", href: "/settings/notifications" },
      { label: "Conversion", href: "/settings/conversion" },
      // AI visibility settings (/settings/ai-visibility) are hidden from the tabs for now; questions are changed on the AI visibility page.
      { label: "Delivery Roadmap", tabLabel: "Delivery roadmap", href: "/settings/delivery-roadmap" },
    ],
  },
];

/** Names for pages below a nav entry, shown in the breadcrumb instead of "Details". */
export const DETAIL_LABELS: Record<string, string> = {
  "/settings/integrations/search-console": "Search Console",
  "/settings/integrations/google-analytics": "Google Analytics",
  "/settings/integrations/teamwork": "Teamwork",
  "/settings/integrations/website-forms": "Website forms",
};

export interface ActiveNav {
  group: NavGroup;
  item: NavItem;
}

/**
 * Finds the nav entry for a path. The longest matching href wins, so
 * `/ai-agents/content` resolves to that agent and `/leads/abc` to the inbox.
 */
export function findActiveNav(pathname: string): ActiveNav | null {
  let best: ActiveNav | null = null;
  for (const group of NAVIGATION) {
    for (const item of group.items) {
      const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (matches && (!best || item.href.length > best.item.href.length)) {
        best = { group, item };
      }
    }
  }
  return best;
}

/** The tab bar for a sectioned page, or null when the page has none. */
export function findSectionTabs(pathname: string): { group: NavGroup; activeHref: string } | null {
  const active = findActiveNav(pathname);
  if (!active?.group.tabs) return null;
  return { group: active.group, activeHref: active.item.href };
}
