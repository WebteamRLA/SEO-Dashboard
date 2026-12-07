import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { authorizeUrl, emailFromIdToken, grantsScope, SCOPES, usableProperties, usableSites } = await import("./oauth");
const SEARCH_CONSOLE_SCOPE = SCOPES["search-console"];

const jwt = (claims: object) => `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;

describe("authorizeUrl", () => {
  const config = { clientId: "id", clientSecret: "secret", site: "https://dash.example" };

  it("asks for read-only access to one source with a lasting token, and comes back to that source", () => {
    const url = new URL(authorizeUrl(config, "search-console", "abc"));
    expect(url.searchParams.get("scope")).toBe(`openid email ${SEARCH_CONSOLE_SCOPE}`);
    expect(url.searchParams.get("redirect_uri")).toBe("https://dash.example/api/google/search-console/callback");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toContain("consent");
    expect(url.searchParams.get("state")).toBe("abc");
    expect(url.toString()).not.toContain("secret");

    const analytics = new URL(authorizeUrl(config, "analytics", "abc"));
    expect(analytics.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/analytics.readonly");
    expect(analytics.searchParams.get("redirect_uri")).toBe("https://dash.example/api/google/analytics/callback");
  });
});

describe("emailFromIdToken", () => {
  it("reads the email and tolerates a missing or damaged token", () => {
    expect(emailFromIdToken(jwt({ email: "seo@client.com" }))).toBe("seo@client.com");
    expect(emailFromIdToken(undefined)).toBeNull();
    expect(emailFromIdToken("not-a-jwt")).toBeNull();
    expect(emailFromIdToken("a.%%%.c")).toBeNull();
  });
});

describe("grantsScope", () => {
  it("is true only when that scope was granted", () => {
    expect(grantsScope(`openid ${SEARCH_CONSOLE_SCOPE} https://www.googleapis.com/auth/userinfo.email`, SEARCH_CONSOLE_SCOPE)).toBe(true);
    expect(grantsScope("openid https://www.googleapis.com/auth/userinfo.email", SEARCH_CONSOLE_SCOPE)).toBe(false);
    expect(grantsScope(`openid ${SEARCH_CONSOLE_SCOPE}`, SCOPES.analytics)).toBe(false);
    expect(grantsScope(undefined, SEARCH_CONSOLE_SCOPE)).toBe(false);
  });
});

describe("usableSites", () => {
  it("keeps readable properties, sorted, and drops unverified ones", () => {
    expect(
      usableSites({
        siteEntry: [
          { siteUrl: "sc-domain:b.com", permissionLevel: "siteOwner" },
          { siteUrl: "https://a.com/", permissionLevel: "siteRestrictedUser" },
          { siteUrl: "https://c.com/", permissionLevel: "siteUnverifiedUser" },
          { siteUrl: 42, permissionLevel: "siteOwner" },
        ],
      }),
    ).toEqual([
      { id: "sc-domain:b.com", name: "b.com", detail: "Domain property · Owner" },
      { id: "https://a.com/", name: "https://a.com/", detail: "URL-prefix property · Restricted user" },
    ]);
    expect(usableSites({})).toEqual([]);
    expect(usableSites(null)).toEqual([]);
  });
});

describe("usableProperties", () => {
  it("lists every GA4 property across accounts and pages, with its numeric ID", () => {
    expect(
      usableProperties([
        {
          accountSummaries: [
            {
              displayName: "Right Left Agency",
              propertySummaries: [
                { property: "properties/314887303", displayName: "RLA website" },
                { property: "not-a-property", displayName: "Broken" },
              ],
            },
          ],
        },
        { accountSummaries: [{ displayName: "Client", propertySummaries: [{ property: "properties/42", displayName: "" }] }] },
        null,
      ]),
    ).toEqual([
      { id: "42", name: "Property 42", detail: "Client · ID 42" },
      { id: "314887303", name: "RLA website", detail: "Right Left Agency · ID 314887303" },
    ]);
  });
});
