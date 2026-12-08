import { describe, expect, it } from "vitest";
import { buildDataSources, buildManagedTools, type IntegrationFacts } from "./integrations";

const NOW = Date.parse("2026-12-07T12:00:00Z");

const facts = (overrides: Partial<IntegrationFacts> = {}): IntegrationFacts => ({
  lastSubmissionAt: null,
  quickbooks: null,
  google: { "search-console": null, analytics: null },
  teamwork: null,
  forms: null,
  runs: { speed: null, indexing: null, crawl: null, aiVisibility: null },
  canManage: true,
  now: NOW,
  staleRunMs: 20 * 60_000,
  aiStaleRunMs: 15 * 60_000,
  ...overrides,
});

const FULL_ENV = {
  GOOGLE_SERVICE_ACCOUNT_KEY: "{}",
  GSC_SITE_URL: "https://www.rightleftagency.com/",
  GA4_PROPERTY_ID: "properties/314887303",
  TEAMWORK_BASE_URL: "https://rla.teamwork.com/",
  TEAMWORK_API_KEY: "secret-key",
  FLUENT_FORMS_WEBHOOK_SECRET: "secret",
  QUICKBOOKS_CLIENT_ID: "id",
  QUICKBOOKS_CLIENT_SECRET: "secret",
  RESEND_API_KEY: "re_secret",
};

const byId = (env: Record<string, string>, f = facts()) => Object.fromEntries(buildDataSources(env, f).map((s) => [s.id, s]));

describe("buildDataSources", () => {
  it("shows everything as not connected with no settings", () => {
    const sources = buildDataSources({}, facts());
    expect(sources.map((s) => s.id)).not.toContain("email");
    expect(sources.map((s) => s.state)).toEqual(["off", "off", "off", "off", "off"]);
    // Search Console, GA4 and Teamwork can be connected from the dashboard without server keys.
    expect(sources.filter((s) => s.actions.length > 0).map((s) => s.id)).toEqual(["gsc", "ga4", "teamwork", "forms"]);
    expect(buildDataSources({}, facts({ canManage: false })).every((s) => s.actions.length === 0)).toBe(true);
  });

  it("shows the account for configured sources and never a secret", () => {
    const sources = byId(FULL_ENV, facts({ lastSubmissionAt: "2026-12-05T15:00:00Z" }));
    expect(sources.gsc!.detail).toBe("https://www.rightleftagency.com/");
    expect(sources.ga4!.detail).toBe("Property 314887303");
    expect(sources.teamwork!.detail).toBe("rla.teamwork.com · Board moves not synced back yet");
    expect(sources.forms!.detail).toMatch(/^Last form received /);
    expect(JSON.stringify(Object.values(sources))).not.toMatch(/secret/);
  });

  it("flags a partly set up source and names the missing setting", () => {
    const sources = byId({ GSC_SITE_URL: "sc-domain:example.com" });
    expect(sources.gsc!.state).toBe("attention");
    expect(sources.gsc!.detail).toBe("Missing server setting: GOOGLE_SERVICE_ACCOUNT_KEY");
  });

  it("follows the Teamwork connection set on the dashboard", () => {
    const disconnect = { kind: "disconnect-teamwork", label: "Disconnect" };
    const change = (label: string) => ({ kind: "link", label, href: "/settings/integrations/teamwork" });

    // Server settings only.
    expect(byId(FULL_ENV).teamwork!.actions).toEqual([change("Change"), disconnect]);
    expect(byId({}).teamwork!.actions).toEqual([change("Connect")]);

    const account = {
      mode: "account" as const,
      baseUrl: "https://other.teamwork.com",
      person: "Sam Lee",
      seoProject: { id: "1", name: "SEO" },
      pipelineProject: { id: "2", name: "Pipeline" },
      connectedAt: "2026-12-01T00:00:00Z",
      connectedBy: "Admin",
    };
    const connected = byId({}, facts({ teamwork: account })).teamwork!;
    expect(connected.state).toBe("connected");
    expect(connected.detail).toBe("other.teamwork.com · Sam Lee · Board moves not synced back yet");
    expect(connected.actions).toEqual([change("Change"), disconnect]);

    const choosing = byId(FULL_ENV, facts({ teamwork: { ...account, pipelineProject: null } })).teamwork!;
    expect(choosing.state).toBe("attention");
    expect(choosing.statusLabel).toBe("Choose projects");
    expect(choosing.actions).toEqual([change("Choose projects"), disconnect]);

    // Disconnected stays off even with server keys.
    const off = byId(FULL_ENV, facts({ teamwork: { mode: "off", changedAt: "2026-12-02T00:00:00Z", changedBy: "Admin" } })).teamwork!;
    expect(off.state).toBe("off");
    expect(off.statusLabel).toBe("Disconnected");
    expect(off.actions).toEqual([change("Connect")]);

    expect(byId(FULL_ENV, facts({ canManage: false, teamwork: account })).teamwork!.actions).toEqual([]);
  });

  it("follows the website form secret set on the dashboard", () => {
    const disconnect = { kind: "disconnect-forms", label: "Disconnect" };
    const change = (label: string) => ({ kind: "link", label, href: "/settings/integrations/website-forms" });

    expect(byId(FULL_ENV).forms!.actions).toEqual([change("Change"), disconnect]);
    expect(byId({}).forms!.actions).toEqual([change("Connect")]);

    const created = byId({}, facts({ forms: { mode: "secret", createdAt: "2026-12-01T00:00:00Z", createdBy: "Admin" } })).forms!;
    expect(created.state).toBe("connected");
    expect(created.actions).toEqual([change("Change"), disconnect]);

    // Disconnected stays off even with the server secret.
    const off = byId(FULL_ENV, facts({ forms: { mode: "off", changedAt: "2026-12-02T00:00:00Z", changedBy: "Admin" } })).forms!;
    expect(off.state).toBe("off");
    expect(off.statusLabel).toBe("Disconnected");
    expect(off.actions).toEqual([change("Connect")]);

    expect(byId(FULL_ENV, facts({ canManage: false })).forms!.actions).toEqual([]);
  });

  it("offers admins QuickBooks connect, disconnect and reconnect", () => {
    expect(byId(FULL_ENV).quickbooks!.actions).toEqual([{ kind: "link", label: "Connect", href: "/quickbooks/connect" }]);

    const company = { companyName: "Sandbox Co", realmId: "1", environment: "sandbox" as const, refreshExpiresAt: "2027-03-01T00:00:00Z" };
    const connected = byId(FULL_ENV, facts({ quickbooks: company })).quickbooks!;
    expect(connected.state).toBe("connected");
    expect(connected.detail).toBe("Sandbox Co · Sandbox");
    expect(connected.actions.map((a) => a.label)).toEqual(["Disconnect"]);

    const expired = byId(FULL_ENV, facts({ quickbooks: { ...company, refreshExpiresAt: "2026-12-01T00:00:00Z" } })).quickbooks!;
    expect(expired.state).toBe("attention");
    expect(expired.actions.map((a) => a.label)).toEqual(["Reconnect"]);

    expect(byId(FULL_ENV, facts({ quickbooks: company, canManage: false })).quickbooks!.actions).toEqual([]);
  });

  describe("Google sources", () => {
    const labels = (source: { actions: { label: string; kind: string }[] }) => source.actions.map((a) => `${a.kind}:${a.label}`);
    const google = (gsc: IntegrationFacts["google"]["search-console"], ga4: IntegrationFacts["google"]["analytics"] = null) =>
      facts({ google: { "search-console": gsc, analytics: ga4 } });
    const account = { mode: "account" as const, email: "seo@client.com", connectedAt: "2026-12-07T10:00:00Z", connectedBy: "Raihan" };
    const off = { mode: "off" as const, changedAt: "2026-12-07T10:00:00Z", changedBy: "Raihan" };

    it("lets admins change or disconnect the service account from the server settings", () => {
      for (const id of ["gsc", "ga4"]) {
        const source = byId(FULL_ENV)[id]!;
        expect(source.state).toBe("connected");
        expect(labels(source)).toEqual(["link:Change", "disconnect-google:Disconnect"]);
        expect(byId(FULL_ENV, facts({ canManage: false }))[id]!.actions).toEqual([]);
      }
      expect(byId(FULL_ENV).ga4!.actions[0]).toEqual({ kind: "link", label: "Change", href: "/settings/integrations/google-analytics" });
      expect(byId(FULL_ENV).ga4!.actions[1]).toEqual({ kind: "disconnect-google", label: "Disconnect", source: "analytics" });
    });

    it("shows a connected Google account with its site or property", () => {
      const sources = byId(
        {},
        google(
          { ...account, target: "sc-domain:client.com", targetName: "client.com" },
          { ...account, target: "123456", targetName: "Client website" },
        ),
      );
      expect(sources.gsc!.detail).toBe("sc-domain:client.com · seo@client.com");
      expect(sources.ga4!.state).toBe("connected");
      expect(sources.ga4!.detail).toBe("Client website (123456) · seo@client.com");
      expect(labels(sources.ga4!)).toEqual(["link:Change", "disconnect-google:Disconnect"]);
    });

    it("asks for a site or property when none is chosen", () => {
      const sources = byId(FULL_ENV, google({ ...account, target: null, targetName: null }, { ...account, target: null, targetName: null }));
      expect(sources.gsc!.state).toBe("attention");
      expect(sources.gsc!.statusLabel).toBe("Choose a site");
      expect(labels(sources.gsc!)).toEqual(["link:Choose site", "disconnect-google:Disconnect"]);
      expect(sources.ga4!.statusLabel).toBe("Choose a property");
    });

    it("stays disconnected even with a service account in the server settings", () => {
      const sources = byId(FULL_ENV, google(off, off));
      for (const id of ["gsc", "ga4"]) {
        expect(sources[id]!.state).toBe("off");
        expect(sources[id]!.statusLabel).toBe("Disconnected");
        expect(sources[id]!.detail).toMatch(/^Disconnected .+ by Raihan$/);
        expect(labels(sources[id]!)).toEqual(["link:Connect"]);
      }
    });

    it("marks the indexing check not set up once Search Console is disconnected", () => {
      expect(buildManagedTools(FULL_ENV, google(off)).find((t) => t.id === "indexing")!.statusLabel).toBe("Not set up");
      expect(buildManagedTools(FULL_ENV, facts()).find((t) => t.id === "indexing")!.statusLabel).toBe("Not run yet");
    });
  });
});

describe("buildManagedTools", () => {
  it("reads the latest run of each check", () => {
    const tools = Object.fromEntries(
      buildManagedTools(
        { ...FULL_ENV, PAGESPEED_API_KEY: "k", TREG_TOKEN: "t" },
        facts({
          runs: {
            speed: { status: "ok", startedAt: "2026-12-07T07:00:00Z", finishedAt: "2026-12-07T07:01:00Z" },
            indexing: { status: "running", startedAt: "2026-12-07T06:00:00Z", finishedAt: null },
            crawl: { status: "error", startedAt: "2026-12-01T08:00:00Z", finishedAt: "2026-12-01T08:05:00Z" },
            aiVisibility: { status: "running", startedAt: "2026-12-07T11:50:00Z", finishedAt: null },
          },
        }),
      ).map((t) => [t.id, t]),
    );
    expect(tools.speed!.statusLabel).toBe("Active");
    // Running for six hours: the function died.
    expect(tools.indexing!.statusLabel).toBe("Failed");
    expect(tools.crawl!.statusLabel).toBe("Failed");
    expect(tools["google-sign-in"]!.statusLabel).toBe("Not set up");
    // Started ten minutes ago, inside its own 15-minute limit.
    expect(tools["ai-visibility"]!.statusLabel).toBe("Running");
  });

  it("marks the speed test not set up without a PageSpeed key", () => {
    const speed = buildManagedTools({}, facts()).find((t) => t.id === "speed")!;
    expect(speed.statusLabel).toBe("Not set up");
  });

  it("marks the AI visibility check not set up without a treg key or a full DataForSEO login", () => {
    const ai = buildManagedTools({ DATAFORSEO_LOGIN: "l" }, facts()).find((t) => t.id === "ai-visibility")!;
    expect(ai.statusLabel).toBe("Not set up");
  });

  it("accepts either a treg key or a DataForSEO login for the AI visibility check", () => {
    for (const env of [{ TREG_TOKEN: "t" }, { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" }]) {
      expect(buildManagedTools(env, facts()).find((t) => t.id === "ai-visibility")!.statusLabel).toBe("Not run yet");
    }
  });
});
