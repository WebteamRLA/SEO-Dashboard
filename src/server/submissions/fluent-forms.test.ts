import { describe, expect, it } from "vitest";
import { flattenFields, parseFormEncoded, toSubmission } from "./fluent-forms";

const SITE = "https://rightleftagency.com";

// Made-up people only: this repository is public.
const CONTACT_US = {
  __fluent_form_embded_post_id: "12",
  _fluentform_4_fluentformnonce: "abc123",
  _wp_http_referer: "/contact-us/",
  names: { first_name: "Ada", last_name: "Example" },
  email: "Ada@Example.com",
  phone: "+1 555 0100",
  input_text: "Example Co",
  checkbox: ["SEO", "Web design"],
  message: "We need a new site.",
  "g-recaptcha-response": "token",
};

describe("toSubmission", () => {
  it("reads contact details and keeps every answer in order", () => {
    const submission = toSubmission(CONTACT_US, { formName: "Contact Us Form", siteUrl: SITE });
    expect(submission).toMatchObject({
      formName: "Contact Us Form",
      name: "Ada Example",
      email: "ada@example.com",
      phone: "+1 555 0100",
      message: "We need a new site.",
      pageUrl: "https://rightleftagency.com/contact-us/",
      entryId: null,
    });
    expect(submission?.fields).toEqual([
      { label: "Name", value: "Ada Example" },
      { label: "Email", value: "Ada@Example.com" },
      { label: "Phone", value: "+1 555 0100" },
      { label: "Input text", value: "Example Co" },
      { label: "Checkbox", value: "SEO, Web design" },
      { label: "Message", value: "We need a new site." },
    ]);
  });

  it("drops hidden and anti-spam fields", () => {
    const labels = toSubmission(CONTACT_US, { formName: null, siteUrl: SITE })?.fields.map((field) => field.label);
    expect(labels?.some((label) => /nonce|recaptcha|referer|embded/i.test(label))).toBe(false);
  });

  it("stores a form with no contact details, such as a survey", () => {
    const submission = toSubmission({ rating: "5", feedback: "Great" }, { formName: "Survey", siteUrl: SITE });
    expect(submission?.name).toBeNull();
    expect(submission?.fields).toHaveLength(2);
  });

  it("names the form from the body, then the URL, then a fallback", () => {
    expect(toSubmission({ form_title: "Quote", email: "a@b.co" }, { formName: "X", siteUrl: SITE })?.formName).toBe("Quote");
    expect(toSubmission({ email: "a@b.co" }, { formName: null, siteUrl: SITE })?.formName).toBe("Website form");
  });

  it("rejects a body with no answers", () => {
    expect(toSubmission({ _wp_http_referer: "/x/", __fluent_form_embded_post_id: "1" }, { formName: null, siteUrl: SITE })).toBeNull();
  });

  it("gives the same identity to the same answers, and a different one to different answers", () => {
    const a = toSubmission(CONTACT_US, { formName: "F", siteUrl: SITE });
    const b = toSubmission({ ...CONTACT_US, _wp_http_referer: "/other/" }, { formName: "F", siteUrl: SITE });
    const c = toSubmission({ ...CONTACT_US, message: "Different" }, { formName: "F", siteUrl: SITE });
    expect(a?.identity).toBe(b?.identity);
    expect(a?.identity).not.toBe(c?.identity);
  });
});

describe("toSubmission with Fluent Forms' __submission block", () => {
  const body = {
    ...CONTACT_US,
    __submission: {
      id: "402",
      form_id: "4",
      status: "unread",
      source_url: "https://example.com/contact-us/",
      user_inputs: { email: "Ada@Example.com" },
    },
  };

  it("takes the entry id and page from it, and never shows it as an answer", () => {
    const submission = toSubmission(body, { formName: "F", siteUrl: SITE });
    expect(submission).toMatchObject({ entryId: "402", pageUrl: "https://example.com/contact-us/", spam: false });
    expect(submission?.fields.some((field) => /submission/i.test(field.label))).toBe(false);
  });

  it("marks an entry Fluent Forms flagged as spam", () => {
    const spam = toSubmission({ ...body, __submission: { ...body.__submission, status: "spam" } }, { formName: "F", siteUrl: SITE });
    expect(spam?.spam).toBe(true);
  });
});

describe("parseFormEncoded", () => {
  it("nests bracketed keys and ignores prototype keys", () => {
    const parsed = parseFormEncoded("names%5Bfirst_name%5D=Ada&__proto__%5Bx%5D=1&tags%5B%5D=a&tags%5B%5D=b");
    expect(parsed).toEqual({ names: { first_name: "Ada" }, tags: ["a", "b"] });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe("flattenFields", () => {
  it("flattens to dotted lower-case keys", () => {
    expect(flattenFields({ Names: { First_Name: "Ada" }, list: [1, 2] })).toEqual({ "names.first_name": "Ada", list: "1, 2" });
  });
});
