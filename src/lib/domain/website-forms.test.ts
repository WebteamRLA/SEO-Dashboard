import { describe, expect, it } from "vitest";
import { elementorWebhookAddress, formsWebhookAddress } from "./website-forms";

describe("formsWebhookAddress", () => {
  it("builds the address from the dashboard's own address", () => {
    expect(formsWebhookAddress("https://seo.rightleftagency.com/")).toBe("https://seo.rightleftagency.com/api/leads/fluent-forms");
  });

  it("names the form in ?form=", () => {
    expect(formsWebhookAddress("http://localhost:3000", " Contact Us Form ")).toBe(
      "http://localhost:3000/api/leads/fluent-forms?form=Contact%20Us%20Form",
    );
  });

  it("gives nothing without a usable address", () => {
    expect(formsWebhookAddress(undefined)).toBeNull();
    expect(formsWebhookAddress("seo.rightleftagency.com")).toBeNull();
  });
});

describe("elementorWebhookAddress", () => {
  it("builds the Elementor address from the dashboard's own address", () => {
    expect(elementorWebhookAddress("https://seo.rightleftagency.com/")).toBe("https://seo.rightleftagency.com/api/leads/elementor");
    expect(elementorWebhookAddress(undefined)).toBeNull();
  });
});
