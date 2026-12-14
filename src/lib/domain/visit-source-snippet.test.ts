import { describe, expect, it } from "vitest";
import { parseVisitSource } from "./visit-source-cookie";
import { VISIT_SOURCE_SCRIPT, visitSourcePlugin } from "./visit-source-snippet";

/** A browser with one cookie jar, enough for the script: it runs the script once per page visited. */
function browser() {
  let jar = "";
  const written: string[] = [];
  function visit(url: string, referrer = "") {
    const location = new URL(url);
    const document = {
      referrer,
      get cookie() {
        return jar;
      },
      set cookie(value: string) {
        written.push(value);
        jar = value.split(";")[0]!;
      },
    };
    new Function("window", "document", VISIT_SOURCE_SCRIPT)({ location }, document);
  }
  const value = () => {
    const raw = jar.split("=").slice(1).join("=");
    return raw ? parseVisitSource(decodeURIComponent(raw)) : null;
  };
  const plant = (cookie: string) => {
    jar = cookie;
  };
  return { visit, value, written, plant };
}

describe("the website's visit-source script", () => {
  it("records a first visit from ChatGPT, and keeps it while the visitor browses", () => {
    const b = browser();
    b.visit("https://rightleftagency.com/seo-services/", "https://chatgpt.com/");
    b.visit("https://rightleftagency.com/contact/", "https://rightleftagency.com/seo-services/");
    expect(b.value()?.first).toMatchObject({ name: "ChatGPT", landingPage: "/seo-services/" });
    expect(b.value()?.last).toMatchObject({ name: "ChatGPT", landingPage: "/seo-services/" });
    expect(b.written).toHaveLength(1);
    expect(b.written[0]).toMatch(/; path=\/; max-age=7776000; SameSite=Lax; Secure$/);
  });

  it("keeps the first visit and updates the latest when they come back from elsewhere", () => {
    const b = browser();
    b.visit("https://rightleftagency.com/", "https://www.google.com/");
    b.visit("https://rightleftagency.com/pricing/?utm_source=linkedin&utm_medium=paid_social&utm_campaign=q4&li_fat_id=abc");
    expect(b.value()?.first).toMatchObject({ name: "Google Search", landingPage: "/" });
    expect(b.value()?.last).toMatchObject({ name: "LinkedIn Ads", utmCampaign: "q4", landingPage: "/pricing/" });
  });

  it("records a direct first visit, and a direct return changes nothing", () => {
    const b = browser();
    b.visit("https://rightleftagency.com/about/");
    expect(b.value()?.first).toMatchObject({ name: "Direct", landingPage: "/about/" });
    b.visit("https://rightleftagency.com/clutch-reviews/", "https://clutch.co/profile/right-left-agency");
    b.visit("https://rightleftagency.com/");
    expect(b.value()?.first.name).toBe("Direct");
    expect(b.value()?.last.name).toBe("Clutch");
  });

  it("counts a Google Ads click by its click id, and the site's own subdomains as the same site", () => {
    const b = browser();
    b.visit("https://www.rightleftagency.com/?gclid=xyz", "https://blog.rightleftagency.com/post/");
    expect(b.value()?.first.name).toBe("Google Ads");
  });

  it("starts over when the cookie is not its own shape", () => {
    const b = browser();
    b.plant(`other=1; rla_visit_source=${encodeURIComponent(JSON.stringify({ v: 2, first: {} }))}`);
    b.visit("https://rightleftagency.com/", "https://perplexity.ai/");
    expect(b.value()?.first.name).toBe("Perplexity");
    const broken = browser();
    broken.plant("rla_visit_source=%7Bnot-json");
    broken.visit("https://rightleftagency.com/", "https://claude.ai/");
    expect(broken.value()?.first.name).toBe("Claude");
  });
});

describe("the script's cookie size", () => {
  it("drops the campaigns rather than write a cookie the browser would refuse", () => {
    const b = browser();
    const long = encodeURIComponent("日本語".repeat(40));
    b.visit(`https://rightleftagency.com/?utm_source=${long}&utm_medium=${long}&utm_campaign=${long}`, "https://chatgpt.com/");
    b.visit(`https://rightleftagency.com/?utm_source=${long}&utm_medium=${long}&utm_campaign=${long}`, "https://claude.ai/");
    const written = b.written.at(-1)!.split(";")[0]!;
    expect(written.length).toBeLessThan(4000);
    expect(b.value()?.first.utmCampaign).toBeNull();
    expect(b.value()?.last.name).not.toBe("Direct");
  });
});

describe("visitSourcePlugin", () => {
  const plugin = visitSourcePlugin("https://seo.rightleftagency.com/api/leads/elementor");

  it("adds the cookie only to this dashboard's address", () => {
    expect(plugin).toContain("( $parts['host'] ?? '' ) !== 'seo.rightleftagency.com'");
    expect(plugin).toContain("$body['rla_visit_source'] = $visit;");
  });

  it("sends the cookie again from the server, raw, at most once a day", () => {
    expect(plugin).toContain("setrawcookie( 'rla_visit_source', rawurlencode( $visit )");
    expect(plugin).toContain("! empty( $_COOKIE['rla_visit_source_kept'] )");
  });

  it("appends to a string body only when it is form-encoded, never to JSON it could not read", () => {
    expect(plugin).toContain("! in_array( substr( ltrim( $body ), 0, 1 ), array( '{', '[' ), true )");
  });

  it("makes Fluent Forms send webhooks during the submission", () => {
    expect(plugin).toContain("add_filter( 'fluentform/notifying_async_webhook', '__return_false' );");
  });

  it("prints the script inside a nowdoc whose end marker starts its own line", () => {
    expect(plugin).toContain(`<<<'RLA_VISIT_SOURCE'\n<script>\n${VISIT_SOURCE_SCRIPT}\n</script>\n\nRLA_VISIT_SOURCE;\n`);
    expect(VISIT_SOURCE_SCRIPT).not.toContain("RLA_VISIT_SOURCE");
  });
});
