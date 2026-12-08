/**
 * What Settings › Integrations shows: every outside tool this dashboard reads
 * from or sends to, and whether it is set up. Pure: the server settings and a
 * few stored facts come in, the rows go out. Tested in integrations.test.ts.
 *
 * Only names of server settings are ever read here for presence, never shown
 * as values. The values shown are the Search Console site address, the GA4
 * property number and name, and the email of a Google account connected to
 * either, none of them secret.
 */
import { GOOGLE_SOURCES, type GoogleConnection, type GoogleSourceId } from "@/lib/domain/google-sources";
import type { TeamworkConnectionView } from "@/lib/domain/teamwork-site";
import { FORMS_SETTINGS, type FormsConnectionView } from "@/lib/domain/website-forms";
import { formatDate } from "@/lib/format";
import type { ISODateTime, StatusTone } from "@/lib/types";

export type IntegrationState = "connected" | "attention" | "off";

/** A button on a card: a link, or a Google source's Disconnect (confirmed, then a server action). */
export type IntegrationAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "disconnect-google"; label: string; source: GoogleSourceId }
  | { kind: "disconnect-teamwork"; label: string }
  | { kind: "disconnect-forms"; label: string };

/** Where admins change the Teamwork connection. */
export const TEAMWORK_SETTINGS = "/settings/integrations/teamwork";

/** A tool that feeds the dashboard: shown as a card. */
export interface DataSource {
  id: "gsc" | "ga4" | "teamwork" | "forms" | "quickbooks" | "email";
  name: string;
  description: string;
  /** Dashboard pages that use it. */
  showsIn: string[];
  state: IntegrationState;
  statusLabel: string;
  /** One line under the card: the account, the last activity, or what is missing. */
  detail: string;
  /** Connected and disconnected from the dashboard itself (admins only). */
  actions: IntegrationAction[];
  /** Shown instead when there is no button: where the tool is set up. */
  note: string;
}

/** A tool the agency runs for the account, with nothing to connect: shown as a table row. */
export interface ManagedTool {
  id: "google-sign-in" | "speed" | "indexing" | "crawl" | "ai-visibility";
  name: string;
  description: string;
  showsIn: string;
  tone: StatusTone;
  statusLabel: string;
  detail: string;
}

export interface LatestRun {
  status: string;
  startedAt: ISODateTime;
  finishedAt: ISODateTime | null;
}

export interface IntegrationFacts {
  /** The newest website form the webhook stored. */
  lastSubmissionAt: ISODateTime | null;
  quickbooks: {
    companyName: string | null;
    realmId: string;
    environment: "sandbox" | "production";
    refreshExpiresAt: ISODateTime;
  } | null;
  /** Search Console and GA4 as set on this page; null when nothing is saved and the server settings apply. */
  google: Record<GoogleSourceId, GoogleConnection | null>;
  /** Teamwork as set on this page; null when nothing is saved and the server settings apply. */
  teamwork: TeamworkConnectionView | null;
  /** The form webhook's secret as set on this page; null when the server settings apply. */
  forms: FormsConnectionView | null;
  runs: Record<"speed" | "indexing" | "crawl" | "aiVisibility", LatestRun | null>;
  /** Admins connect and disconnect QuickBooks, Search Console, GA4 and Teamwork. */
  canManage: boolean;
  now: number;
  /** A run still "running" after this long died with its function. */
  staleRunMs: number;
  /** The same for the AI visibility check, which has its own limit. */
  aiStaleRunMs: number;
}

export type Env = Record<string, string | undefined>;

const has = (env: Env, ...keys: string[]) => keys.every((key) => Boolean(env[key]?.trim()));

const missing = (env: Env, keys: string[]) => keys.filter((key) => !env[key]?.trim());

function hostOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url.trim()).host : null;
  } catch {
    return null;
  }
}

/** Connected when every setting is there, off when none is, and needs attention when only some are. */
function bySettings(env: Env, keys: string[]): { state: IntegrationState; missing: string[] } {
  const gaps = missing(env, keys);
  if (gaps.length === 0) return { state: "connected", missing: [] };
  return { state: gaps.length === keys.length ? "off" : "attention", missing: gaps };
}

const STATUS_LABEL: Record<IntegrationState, string> = {
  connected: "Connected",
  attention: "Needs attention",
  off: "Not connected",
};

function partly(gaps: string[]): string {
  return `Missing server setting${gaps.length > 1 ? "s" : ""}: ${gaps.join(", ")}`;
}

const SERVER_NOTE = "Set in server settings";
const ADMIN_NOTE = "Admins manage this connection";

const GOOGLE_CARDS = {
  "search-console": {
    id: "gsc",
    description: "Clicks, impressions and positions, and which pages Google has indexed",
    showsIn: ["Search performance", "Site health"],
    serverKey: "GSC_SITE_URL",
  },
  analytics: {
    id: "ga4",
    description: "Visits, channels and the events visitors trigger on the website",
    showsIn: ["Overview", "Traffic", "Events", "Conversion"],
    serverKey: "GA4_PROPERTY_ID",
  },
} as const;

/** What the server settings read: the site address, or "Property <id>". */
function serverTarget(env: Env, source: GoogleSourceId): string {
  const value = env[GOOGLE_CARDS[source].serverKey]!.trim();
  return source === "search-console" ? value : `Property ${value.replace(/^properties\//, "")}`;
}

/**
 * Search Console or GA4: a Google account an admin connected here, switched
 * off here, or (nothing saved) the service account in the server settings.
 */
function googleSource(env: Env, facts: IntegrationFacts, source: GoogleSourceId): DataSource {
  const card = GOOGLE_CARDS[source];
  const meta = GOOGLE_SOURCES[source];
  const base = { id: card.id, name: meta.name, description: card.description, showsIn: [...card.showsIn] };
  const admin = facts.canManage;
  const link = (label: string): IntegrationAction[] => (admin ? [{ kind: "link", label, href: meta.settingsPath }] : []);
  const disconnect: IntegrationAction[] = admin ? [{ kind: "disconnect-google", label: "Disconnect", source }] : [];
  const note = admin ? SERVER_NOTE : ADMIN_NOTE;
  const connection = facts.google[source];

  if (connection?.mode === "off") {
    return {
      ...base,
      state: "off",
      statusLabel: "Disconnected",
      detail: `Disconnected ${formatDate(connection.changedAt)} by ${connection.changedBy}`,
      actions: link("Connect"),
      note,
    };
  }
  if (connection?.mode === "account") {
    const account = connection.email ?? "Google account";
    if (!connection.target) {
      return {
        ...base,
        state: "attention",
        statusLabel: `Choose a ${meta.target.one}`,
        detail: `${account} · no ${meta.target.one} chosen yet`,
        actions: [...link(`Choose ${meta.target.one}`), ...disconnect],
        note,
      };
    }
    const shown =
      source === "search-console"
        ? connection.target
        : connection.targetName
          ? `${connection.targetName} (${connection.target})`
          : `Property ${connection.target}`;
    return {
      ...base,
      state: "connected",
      statusLabel: STATUS_LABEL.connected,
      detail: `${shown} · ${account}`,
      actions: [...link("Change"), ...disconnect],
      note,
    };
  }
  const settings = bySettings(env, ["GOOGLE_SERVICE_ACCOUNT_KEY", card.serverKey]);
  return {
    ...base,
    state: settings.state,
    statusLabel: STATUS_LABEL[settings.state],
    detail:
      settings.state === "connected" ? serverTarget(env, source) : settings.state === "off" ? "Not connected yet" : partly(settings.missing),
    actions: settings.state === "connected" ? [...link("Change"), ...disconnect] : link("Connect"),
    note,
  };
}

/**
 * Teamwork: a site and API key an admin connected here, switched off here,
 * or (nothing saved) the site and key in the server settings.
 */
function teamworkSource(env: Env, facts: IntegrationFacts): DataSource {
  const base = {
    id: "teamwork" as const,
    name: "Teamwork",
    description: "SEO tasks from the SEO project, and a card on the Pipeline board for every lead",
    showsIn: ["Tasks", "Leads"],
  };
  const admin = facts.canManage;
  const link = (label: string): IntegrationAction[] => (admin ? [{ kind: "link", label, href: TEAMWORK_SETTINGS }] : []);
  const disconnect: IntegrationAction[] = admin ? [{ kind: "disconnect-teamwork", label: "Disconnect" }] : [];
  const note = admin ? SERVER_NOTE : ADMIN_NOTE;
  const sync = has(env, "TEAMWORK_WEBHOOK_TOKEN") ? "Two-way sync" : "Board moves not synced back yet";
  const connection = facts.teamwork;

  if (connection?.mode === "off") {
    return {
      ...base,
      state: "off",
      statusLabel: "Disconnected",
      detail: `Disconnected ${formatDate(connection.changedAt)} by ${connection.changedBy}`,
      actions: link("Connect"),
      note,
    };
  }
  if (connection?.mode === "account") {
    const host = hostOf(connection.baseUrl) ?? connection.baseUrl;
    if (!connection.seoProject || !connection.pipelineProject) {
      return {
        ...base,
        state: "attention",
        statusLabel: "Choose projects",
        detail: `${host} · projects not chosen yet`,
        actions: [...link("Choose projects"), ...disconnect],
        note,
      };
    }
    return {
      ...base,
      state: "connected",
      statusLabel: STATUS_LABEL.connected,
      detail: [host, connection.person, sync].filter(Boolean).join(" · "),
      actions: [...link("Change"), ...disconnect],
      note,
    };
  }
  const settings = bySettings(env, ["TEAMWORK_BASE_URL", "TEAMWORK_API_KEY"]);
  return {
    ...base,
    state: settings.state,
    statusLabel: STATUS_LABEL[settings.state],
    detail:
      settings.state !== "connected"
        ? settings.state === "off" ? "Not connected yet" : partly(settings.missing)
        : [hostOf(env.TEAMWORK_BASE_URL), sync].filter(Boolean).join(" · "),
    actions: settings.state === "connected" ? [...link("Change"), ...disconnect] : link("Connect"),
    note,
  };
}

/**
 * Website forms: the webhook secret an admin created here, forms switched off
 * here, or (nothing saved) FLUENT_FORMS_WEBHOOK_SECRET in the server settings.
 */
function formsSource(env: Env, facts: IntegrationFacts): DataSource {
  const base = {
    id: "forms" as const,
    name: "Website forms",
    description: "Every form sent from the website through the Fluent Forms webhook",
    showsIn: ["Submissions", "Leads"],
  };
  const admin = facts.canManage;
  const link = (label: string): IntegrationAction[] => (admin ? [{ kind: "link", label, href: FORMS_SETTINGS }] : []);
  const disconnect: IntegrationAction[] = admin ? [{ kind: "disconnect-forms", label: "Disconnect" }] : [];
  const note = admin ? SERVER_NOTE : ADMIN_NOTE;
  const connection = facts.forms;

  if (connection?.mode === "off") {
    return {
      ...base,
      state: "off",
      statusLabel: "Disconnected",
      detail: `Disconnected ${formatDate(connection.changedAt)} by ${connection.changedBy}`,
      actions: link("Connect"),
      note,
    };
  }
  const on = connection?.mode === "secret" || has(env, "FLUENT_FORMS_WEBHOOK_SECRET");
  return {
    ...base,
    state: on ? "connected" : "off",
    statusLabel: STATUS_LABEL[on ? "connected" : "off"],
    detail: !on
      ? "Not receiving forms"
      : facts.lastSubmissionAt
        ? `Last form received ${formatDate(facts.lastSubmissionAt)}`
        : "No forms received yet",
    actions: on ? [...link("Change"), ...disconnect] : link("Connect"),
    note,
  };
}

export function buildDataSources(env: Env, facts: IntegrationFacts): DataSource[] {
  const emailOn = has(env, "RESEND_API_KEY");
  const emailFrom = env.RESEND_FROM?.trim();

  return [
    googleSource(env, facts, "search-console"),
    googleSource(env, facts, "analytics"),
    teamworkSource(env, facts),
    formsSource(env, facts),
    quickBooksSource(env, facts),
    {
      id: "email",
      name: "Email (Resend)",
      description: "Sends team invitations and new-lead emails",
      showsIn: ["Settings", "Notifications"],
      state: emailOn ? "connected" : "off",
      statusLabel: STATUS_LABEL[emailOn ? "connected" : "off"],
      detail: emailOn ? `Sends as ${emailFrom ? emailFrom : "the default sender"}` : "Emails are not sent",
      actions: [],
      note: SERVER_NOTE,
    },
  ];
}

function quickBooksSource(env: Env, facts: IntegrationFacts): DataSource {
  const base = {
    id: "quickbooks" as const,
    name: "QuickBooks Online",
    description: "Payments, sales receipts and open invoices, matched to leads",
    showsIn: ["Revenue"],
  };
  const keys = bySettings(env, ["QUICKBOOKS_CLIENT_ID", "QUICKBOOKS_CLIENT_SECRET"]);
  if (keys.state !== "connected") {
    return {
      ...base,
      state: keys.state,
      statusLabel: STATUS_LABEL[keys.state],
      detail: keys.state === "off" ? "Intuit app keys are not set on the server" : partly(keys.missing),
      actions: [],
      note: SERVER_NOTE,
    };
  }
  const connection = facts.quickbooks;
  const manage = (label: string, href: string): Pick<DataSource, "actions" | "note"> =>
    facts.canManage ? { actions: [{ kind: "link", label, href }], note: SERVER_NOTE } : { actions: [], note: ADMIN_NOTE };
  if (!connection) {
    return { ...base, state: "off", statusLabel: STATUS_LABEL.off, detail: "Not connected yet", ...manage("Connect", "/quickbooks/connect") };
  }
  const company = connection.companyName ?? `Company ${connection.realmId}`;
  const where = connection.environment === "sandbox" ? `${company} · Sandbox` : company;
  if (Date.parse(connection.refreshExpiresAt) <= facts.now) {
    return {
      ...base,
      state: "attention",
      statusLabel: "Reconnect needed",
      detail: `${where} · access expired`,
      ...manage("Reconnect", "/quickbooks/connect"),
    };
  }
  return { ...base, state: "connected", statusLabel: STATUS_LABEL.connected, detail: where, ...manage("Disconnect", "/quickbooks/disconnect") };
}

function runStatus(run: LatestRun | null, facts: IntegrationFacts, staleRunMs = facts.staleRunMs): Pick<ManagedTool, "tone" | "statusLabel" | "detail"> {
  if (!run) return { tone: "neutral", statusLabel: "Not run yet", detail: "Waiting for the first scheduled run" };
  const when = formatDate(run.finishedAt ?? run.startedAt);
  if (run.status === "ok") return { tone: "good", statusLabel: "Active", detail: `Last run ${when}` };
  if (run.status === "running" && facts.now - Date.parse(run.startedAt) < staleRunMs) {
    return { tone: "info", statusLabel: "Running", detail: `Started ${when}` };
  }
  return { tone: "critical", statusLabel: "Failed", detail: `Last run failed ${when}` };
}

export function buildManagedTools(env: Env, facts: IntegrationFacts): ManagedTool[] {
  const notSetUp = (detail: string) => ({ tone: "neutral" as const, statusLabel: "Not set up", detail });
  const googleOn = googleSource(env, facts, "search-console").state === "connected";
  return [
    {
      id: "google-sign-in",
      name: "Google sign-in",
      description: "Everyone with access signs in with their Google account",
      showsIn: "Sign-in",
      ...(has(env, "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
        ? { tone: "good" as const, statusLabel: "Active", detail: "Google accounts only" }
        : notSetUp("Google sign-in keys are not set")),
    },
    {
      id: "speed",
      name: "Speed test (PageSpeed Insights)",
      description: "Tests mobile speed and Core Web Vitals every day",
      showsIn: "Site health",
      ...(has(env, "PAGESPEED_API_KEY") ? runStatus(facts.runs.speed, facts) : notSetUp("PageSpeed key is not set")),
    },
    {
      id: "indexing",
      name: "Indexing check",
      description: "Asks Search Console whether each sitemap page is indexed, every day",
      showsIn: "Site health",
      ...(googleOn ? runStatus(facts.runs.indexing, facts) : notSetUp("Needs Search Console")),
    },
    {
      id: "crawl",
      name: "Weekly site check",
      description: "Crawls the site every Monday for broken links and on-page issues",
      showsIn: "Site health",
      ...runStatus(facts.runs.crawl, facts),
    },
    {
      id: "ai-visibility",
      name: "AI visibility check (treg.to)",
      description: "Asks the buyer questions in ChatGPT, Perplexity, Claude, Gemini and Google AI Mode every Monday",
      showsIn: "AI visibility",
      ...(has(env, "TREG_TOKEN") || has(env, "DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD")
        ? runStatus(facts.runs.aiVisibility, facts, facts.aiStaleRunMs)
        : notSetUp("TREG_TOKEN is not set")),
    },
  ];
}
