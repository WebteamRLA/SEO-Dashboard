import { describe, expect, it } from "vitest";
import { parseCustomHtmlSubmission } from "./custom-html";

const NOW = new Date("2026-12-11T12:00:00Z");
// Made-up people only: this repository is public.
const BASE = { submission_id: "abc-123", form_name: "  Free   Audit Form ", fields: { email: "ada@example.com" } };

function parse(body: unknown) {
  const result = parseCustomHtmlSubmission(body, NOW);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.submission;
}

describe("parseCustomHtmlSubmission", () => {
  it("tidies the form name and labels plain field names", () => {
    const submission = parse({ ...BASE, fields: { your_email: "ada@example.com", "Company Name": "Example Ltd" } });
    expect(submission.formName).toBe("Free Audit Form");
    expect(submission.fields).toEqual([
      { label: "Your email", value: "ada@example.com" },
      { label: "Company Name", value: "Example Ltd" },
    ]);
    expect(submission.email).toBe("ada@example.com");
  });

  it("finds the contact details by the usual names, and joins a split name", () => {
    const submission = parse({
      ...BASE,
      fields: { names: { first_name: "Ada", last_name: "Example" }, "Phone Number": "+1 555 0100", Comments: "Hi", newsletter: true, budget: 5000 },
    });
    expect(submission).toMatchObject({ name: "Ada Example", phone: "+1 555 0100", message: "Hi" });
    expect(submission.fields).toContainEqual({ label: "Name", value: "Ada Example" });
    expect(submission.fields).toContainEqual({ label: "Newsletter", value: "true" });
    expect(submission.fields).toContainEqual({ label: "Budget", value: "5000" });
  });

  it("keeps the source as the page only when it is a web address", () => {
    expect(parse({ ...BASE, source: "https://rightleftagency.com/audit/" }).pageUrl).toBe("https://rightleftagency.com/audit/");
    expect(parse({ ...BASE, source: "landing-page-7" }).pageUrl).toBeNull();
    expect(parse({ ...BASE, source: "javascript:alert(1)" }).pageUrl).toBeNull();
  });

  it("uses the sender's time unless it is ahead of ours", () => {
    expect(parse({ ...BASE, submitted_at: "2026-12-11T09:30:00+02:00" }).submittedAt).toEqual(new Date("2026-12-11T07:30:00Z"));
    expect(parse({ ...BASE, submitted_at: "2026-12-12T12:00:00Z" }).submittedAt).toBeUndefined();
    expect(parse({ ...BASE, submitted_at: "1970-01-01T00:00:00Z" }).submittedAt).toBeUndefined();
    expect(parse(BASE).submittedAt).toBeUndefined();
  });

  it("refuses ids that could not be a plain key", () => {
    for (const id of ["", "has space", "../etc", "a".repeat(129)]) {
      const result = parseCustomHtmlSubmission({ ...BASE, submission_id: id }, NOW);
      expect(result.ok).toBe(false);
    }
  });

  it("names each problem by its field", () => {
    const result = parseCustomHtmlSubmission({ submission_id: 5, fields: { email: { deep: { er: 1 } } }, submitted_at: "yesterday" }, NOW);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((error) => error.startsWith("submission_id "))).toBe(true);
    expect(result.errors.some((error) => error.startsWith("form_name "))).toBe(true);
    expect(result.errors.some((error) => error.startsWith("submitted_at "))).toBe(true);
    expect(result.errors.some((error) => error.startsWith("fields.email"))).toBe(true);
  });

  it("refuses a body that is not an object, and one with too many fields", () => {
    expect(parseCustomHtmlSubmission([], NOW).ok).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`f${index}`, "x"]));
    expect(parseCustomHtmlSubmission({ ...BASE, fields: many }, NOW).ok).toBe(false);
  });

  it("names a bad field name, and refuses names that would read Object.prototype", () => {
    for (const name of ["   ", "constructor", "Prototype"]) {
      const result = parseCustomHtmlSubmission({ ...BASE, fields: { [name]: "x", email: "ada@example.com" } }, NOW);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.join(" ")).not.toContain("must be an object");
    }
  });
});
