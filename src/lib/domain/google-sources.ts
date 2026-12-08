/**
 * The Google sources an admin can connect with a Google account on
 * Settings › Integrations, instead of the service account in the server
 * settings. Shared by the server and the browser: no secrets here.
 */
export type GoogleSourceId = "search-console" | "analytics";

export interface GoogleSourceMeta {
  id: GoogleSourceId;
  /** The card and page title. */
  name: string;
  /** In sentences: "Search Console is disconnected." */
  short: string;
  /** Where admins change the connection. */
  settingsPath: string;
  /** What the admin picks from the account: a Search Console site or a GA4 property. */
  target: { one: string; many: string };
  /** What stops when it is disconnected. */
  usedBy: string;
}

export const GOOGLE_SOURCES: Record<GoogleSourceId, GoogleSourceMeta> = {
  "search-console": {
    id: "search-console",
    name: "Google Search Console",
    short: "Search Console",
    settingsPath: "/settings/integrations/search-console",
    target: { one: "site", many: "sites" },
    usedBy: "Search performance, reports and the Site health indexing check",
  },
  analytics: {
    id: "analytics",
    name: "Google Analytics 4",
    short: "Google Analytics",
    settingsPath: "/settings/integrations/google-analytics",
    target: { one: "property", many: "properties" },
    usedBy: "the Overview, Traffic, Events, Conversion and reports",
  },
};

export const isGoogleSourceId = (value: unknown): value is GoogleSourceId => value === "search-console" || value === "analytics";

/** Something the connected account can read: a Search Console site or a GA4 property. */
export interface GoogleTarget {
  /** As stored: the site address Search Console uses, or the numeric GA4 property ID. */
  id: string;
  name: string;
  /** One quiet line: the property type and permission, or the GA4 account and ID. */
  detail: string;
}

/** A connection set on the dashboard, as pages may see it: never a token. */
export type GoogleConnection =
  | { mode: "off"; changedAt: string; changedBy: string }
  | {
      mode: "account";
      email: string | null;
      /** Null until the admin picks one. */
      target: string | null;
      /** A readable name for the target (a GA4 property's name), when known. */
      targetName: string | null;
      connectedAt: string;
      connectedBy: string;
    };
