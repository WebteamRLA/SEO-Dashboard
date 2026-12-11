import { describe, expect, it } from "vitest";
import { cleanFormName, customHtmlWebhookAddress, elementorWebhookAddress, formsWebhookAddress, isLeadForm, submissionSourceOf, withLeadForm } from "./website-forms";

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

describe("lead forms", () => {
  it("match a form name without caring about capitals or spaces", () => {
    expect(isLeadForm("Free  Audit form ", ["free audit form"])).toBe(true);
    expect(isLeadForm("Newsletter", ["free audit form"])).toBe(false);
    expect(isLeadForm("Anything", [])).toBe(false);
  });

  it("are switched on and off without duplicates", () => {
    expect(withLeadForm(["Contact Form"], "contact form", true)).toEqual(["contact form"]);
    expect(withLeadForm(["Contact Form", "Quote"], "CONTACT FORM", false)).toEqual(["Quote"]);
  });

  it("need a real form name", () => {
    expect(cleanFormName("  Free   Audit Form ")).toBe("Free Audit Form");
    expect(cleanFormName("")).toBeNull();
    expect(cleanFormName("Website form")).toBeNull();
    expect(cleanFormName(42)).toBeNull();
  });
});

describe("submissionSourceOf", () => {
  it("tells which form plugin sent an entry from its stored key", () => {
    expect(submissionSourceOf("fluentforms:123:0123456789abcdef")).toBe("fluent-forms");
    expect(submissionSourceOf("fluentforms:content:abc")).toBe("fluent-forms");
    expect(submissionSourceOf("elementor:content:abc")).toBe("elementor");
    expect(submissionSourceOf("html:3f9c2b1e-8a4d")).toBe("custom-html");
    expect(submissionSourceOf("priority-finder:3f9c2b1e-8a4d")).toBe("priority-finder");
    expect(submissionSourceOf("htmlish")).toBe("other");
    expect(submissionSourceOf("sheet:42")).toBe("other");
    expect(submissionSourceOf("elementorish")).toBe("other");
  });
});

describe("customHtmlWebhookAddress", () => {
  it("is one address for every custom form", () => {
    expect(customHtmlWebhookAddress("https://seo.rightleftagency.com/")).toBe("https://seo.rightleftagency.com/api/leads/html");
    expect(customHtmlWebhookAddress(undefined)).toBeNull();
  });
});
