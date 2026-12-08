import { describe, expect, it } from "vitest";
import { isAdvancedData, redactPayload, toElementorSubmission } from "./elementor";
import { parseFormEncoded } from "./fluent-forms";

const CONTEXT = { formName: null, siteUrl: "https://rightleftagency.com" };

// Made-up people only: this repository is public.
function advanced(extra: Record<string, string> = {}): Record<string, unknown> {
  const field = (id: string, type: string, title: string, value: string) => ({
    [`fields[${id}][id]`]: id,
    [`fields[${id}][type]`]: type,
    [`fields[${id}][title]`]: title,
    [`fields[${id}][value]`]: value,
    [`fields[${id}][raw_value]`]: value,
    [`fields[${id}][required]`]: "1",
  });
  return parseFormEncoded(
    new URLSearchParams({
      "form[id]": "a1b2c3d",
      "form[name]": "Contact Form",
      ...field("name", "text", "Name", "Ada Example"),
      ...field("email", "email", "Email", "Ada@Example.com"),
      ...field("field_9f2", "tel", "Phone", "+1 555 0100"),
      ...field("message", "textarea", "Your project", "We need SEO help."),
      ...field("field_hp", "honeypot", "", "x"),
      ...field("field_cap", "recaptcha_v3", "", "token"),
      ...field("utm", "hidden", "utm_source", "google"),
      "meta[date][title]": "Date",
      "meta[date][value]": "December 8, 2026",
      "meta[time][title]": "Time",
      "meta[time][value]": "9:51 am",
      "meta[page_url][title]": "Page URL",
      "meta[page_url][value]": "https://rightleftagency.com/contact/",
      "meta[remote_ip][title]": "Remote IP",
      "meta[remote_ip][value]": "192.0.2.10",
      "meta[user_agent][title]": "User Agent",
      "meta[user_agent][value]": "Mozilla/5.0",
      ...extra,
    }).toString(),
  );
}

describe("Elementor webhook body with Advanced Data", () => {
  it("is recognised", () => {
    expect(isAdvancedData(advanced())).toBe(true);
    expect(isAdvancedData({ Name: "Ada", form_name: "Contact" })).toBe(false);
  });

  it("reads the form name, contact details, page and every answer", () => {
    const parsed = toElementorSubmission(advanced(), CONTEXT);
    expect(parsed).toMatchObject({
      entryId: null,
      formName: "Contact Form",
      name: "Ada Example",
      email: "ada@example.com",
      phone: "+1 555 0100",
      message: "We need SEO help.",
      pageUrl: "https://rightleftagency.com/contact/",
      spam: false,
    });
    expect(parsed?.fields).toEqual([
      { label: "Name", value: "Ada Example" },
      { label: "Email", value: "Ada@Example.com" },
      { label: "Phone", value: "+1 555 0100" },
      { label: "Your project", value: "We need SEO help." },
      { label: "utm_source", value: "google" },
    ]);
  });

  it("labels a field without a label by its id", () => {
    const body = advanced({ "fields[name][title]": "" });
    expect(toElementorSubmission(body, CONTEXT)?.fields[0]).toEqual({ label: "Name", value: "Ada Example" });
  });

  it("joins first and last name fields", () => {
    const body = parseFormEncoded(
      "fields[first_name][id]=first_name&fields[first_name][type]=text&fields[first_name][title]=First%20name&fields[first_name][value]=Ada" +
        "&fields[last_name][id]=last_name&fields[last_name][type]=text&fields[last_name][title]=Last%20name&fields[last_name][value]=Example",
    );
    expect(toElementorSubmission(body, CONTEXT)?.name).toBe("Ada Example");
  });

  it("falls back to ?form= when the form has no name", () => {
    const parsed = toElementorSubmission(advanced({ "form[name]": "" }), { ...CONTEXT, formName: "Quote Form" });
    expect(parsed?.formName).toBe("Quote Form");
  });

  it("tells two sends of the same answers apart by their date and time", () => {
    const first = toElementorSubmission(advanced(), CONTEXT);
    const again = toElementorSubmission(advanced(), CONTEXT);
    const later = toElementorSubmission(advanced({ "meta[time][value]": "10:02 am" }), CONTEXT);
    expect(first?.identity).toBe(again?.identity);
    expect(first?.identity).not.toBe(later?.identity);
  });

  it("returns null when no field has an answer", () => {
    expect(toElementorSubmission(parseFormEncoded("form[name]=Contact&fields[name][id]=name&fields[name][value]="), CONTEXT)).toBeNull();
    expect(toElementorSubmission(parseFormEncoded("form[id]=a1&form[name]=Contact"), CONTEXT)).toBeNull();
  });

  it("drops the visitor's IP address and browser from the stored body", () => {
    const stored = redactPayload(advanced()) as { meta: Record<string, unknown> };
    expect(Object.keys(stored.meta).sort()).toEqual(["date", "page_url", "time"]);
    expect(redactPayload({ Name: "Ada", "Remote IP": "192.0.2.10", "User Agent": "x" })).toEqual({ Name: "Ada" });
  });
});

describe("Elementor webhook body without Advanced Data", () => {
  it("reads answers keyed by label and leaves out the metadata", () => {
    const body = parseFormEncoded(
      new URLSearchParams({
        Name: "Ada Example",
        Email: "ada@example.com",
        Message: "Hello",
        Date: "December 8, 2026",
        Time: "9:51 am",
        "Page URL": "https://rightleftagency.com/contact/",
        "Remote IP": "192.0.2.10",
        form_id: "a1b2c3d",
        form_name: "Contact Form",
      }).toString(),
    );
    const parsed = toElementorSubmission(body, CONTEXT);
    expect(parsed).toMatchObject({
      entryId: null,
      formName: "Contact Form",
      name: "Ada Example",
      email: "ada@example.com",
      message: "Hello",
      pageUrl: "https://rightleftagency.com/contact/",
    });
    expect(parsed?.fields.map((field) => field.label)).toEqual(["Name", "Email", "Message"]);
  });
});
