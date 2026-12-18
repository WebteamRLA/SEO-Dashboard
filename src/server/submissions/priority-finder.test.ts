import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowedOrigins, parsePriorityFinderSubmission, PRIORITY_FINDER_FORM_NAME } from "./priority-finder";
import { handlePriorityFinderPreflight, handlePriorityFinderWebhook } from "./webhook";

vi.mock("server-only", () => ({}));
const { createDb } = vi.hoisted(() => ({ createDb: vi.fn() }));
vi.mock("@/server/db/client", () => ({ createDb, releaseDb: async () => {} }));
const { readFormsSetting } = vi.hoisted(() => ({
  readFormsSetting: vi.fn<() => Promise<{ mode: "off" } | { mode: "secret"; secret: string } | null>>(),
}));
vi.mock("./connection", () => ({ readFormsSetting }));
const { readLeadForms, ensureLeadCard, scheduled } = vi.hoisted(() => ({
  readLeadForms: vi.fn<() => Promise<string[]>>(),
  ensureLeadCard: vi.fn<(id: string) => Promise<string | undefined>>(),
  scheduled: [] as (() => Promise<void>)[],
}));
vi.mock("./lead-forms", () => ({ readLeadForms }));
vi.mock("./lead-card", () => ({ ensureLeadCard }));
vi.mock("./relabel", () => ({ relabelSubmission: vi.fn() }));
// The webhook makes the Teamwork card after replying: the tests run that work by hand.
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => scheduled.push(task) }));

const ENDPOINT = "https://seo.rightleftagency.com/api/leads/priority-finder";
const QUIZ = "https://quiz.example.com";
const ID = "3f9c2b1e-8a4d-4c7e-9b1a-2d5e6f708192";
// Made-up people only: this repository is public.
const BODY = {
  submission_id: ID,
  source: "https://rightleftagency.com/saas-growth/",
  submitted_at: "2026-12-11T09:30:00Z",
  fields: {
    "Full Name": "Ada Example",
    Email: "Ada@Example.com",
    "Company Website": "https://example.com",
    "MRR Range": "$10k–$50k",
    "Overall Score": "62",
    "Score Label": "Growing",
    "Bottleneck Category": "Acquisition",
    "Recommended Focus": "SEO",
    "Action Steps": "Publish one comparison page a week",
  },
};

interface UpsertArgs {
  where: { entryKey: string };
  create: Record<string, unknown>;
  update: Record<string, unknown>;
}
type Saved = { id: string; isLead: boolean; teamworkTaskId: number | null };

function post(body: unknown, headers: Record<string, string> = {}) {
  return handlePriorityFinderWebhook(
    new Request(ENDPOINT, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", origin: QUIZ, ...headers },
    }),
  );
}

function preflight(origin?: string) {
  return handlePriorityFinderPreflight(
    new Request(ENDPOINT, {
      method: "OPTIONS",
      headers: { "access-control-request-method": "POST", "access-control-request-headers": "content-type", ...(origin ? { origin } : {}) },
    }),
  );
}

function expectCors(response: Response, origin = QUIZ) {
  expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  expect(response.headers.get("vary")).toBe("Origin");
  expect(response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
  expect(response.headers.get("access-control-allow-headers")).toBe("content-type");
  expect(response.headers.get("access-control-max-age")).toBe("86400");
}

describe("Priority Finder webhook", () => {
  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<Saved>>>;
  const findUnique = vi.fn<() => Promise<{ id: string } | null>>();
  const args = () => upsert.mock.calls[0]?.[0] as UpsertArgs;

  beforeEach(() => {
    // The sender's time is kept only when it is not ahead of ours.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    vi.stubEnv("PRIORITY_FINDER_ORIGINS", `${QUIZ}, http://localhost:5173`);
    // The secret the other forms need: the quiz must not need it.
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", "test-secret-value");
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    // Like the database: a created row comes back with the id the request chose.
    upsert = vi.fn(async (call: UpsertArgs) => ({ id: call.create.id as string, isLead: call.create.isLead === true, teamworkTaskId: null }));
    findUnique.mockReset();
    findUnique.mockResolvedValue(null);
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert, findUnique } });
    readLeadForms.mockReset();
    readLeadForms.mockResolvedValue([]);
    ensureLeadCard.mockReset();
    ensureLeadCard.mockResolvedValue(undefined);
    scheduled.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("stores a finished quiz from an allowed origin under its own form and key, with CORS headers", async () => {
    const response = await post(BODY);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expectCors(response);
    expect(args().where.entryKey).toBe(`priority-finder:${ID}`);
    expect(args().create).toMatchObject({
      entryId: ID,
      formName: "SaaS Growth Priority Finder",
      name: "Ada Example",
      email: "ada@example.com",
      pageUrl: "https://rightleftagency.com/saas-growth/",
      submittedAt: new Date("2026-12-11T09:30:00Z"),
    });
    expect(args().create.fields).toContainEqual({ label: "Overall Score", value: "62" });
    expect(args().create.fields).toHaveLength(9);
  });

  it("accepts the second allowed origin too", async () => {
    const response = await post(BODY, { origin: "http://localhost:5173" });
    expect(response.status).toBe(200);
    expectCors(response, "http://localhost:5173");
  });

  it("refuses a missing or unlisted origin, without CORS headers, and stores nothing", async () => {
    for (const origin of ["https://evil.example.net", "https://quiz.example.com.evil.example.net", "null", ""]) {
      const response = await post(BODY, { origin });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ status: "forbidden" });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
    const noOrigin = new Request(ENDPOINT, { method: "POST", body: JSON.stringify(BODY), headers: { "content-type": "application/json" } });
    const response = await handlePriorityFinderWebhook(noOrigin);
    expect(response.status).toBe(403);
    expect(createDb).not.toHaveBeenCalled();
  });

  it("does not take the webhook secret in place of an allowed origin", async () => {
    expect((await post(BODY, { origin: "https://evil.example.net", "x-webhook-secret": "test-secret-value" })).status).toBe(403);
  });

  it("answers an allowed preflight with 204 and the CORS headers, and refuses any other", async () => {
    const allowed = preflight(QUIZ);
    expect(allowed.status).toBe(204);
    expect(allowed.body).toBeNull();
    expectCors(allowed);
    expect(preflight("https://evil.example.net").status).toBe(403);
    expect(preflight().status).toBe(403);
    expect(preflight("https://evil.example.net").headers.get("access-control-allow-origin")).toBeNull();
    // A preflight never reads the database.
    expect(readFormsSetting).not.toHaveBeenCalled();
  });

  it("ignores a form name in the body, so it cannot post into another form", async () => {
    resetToLeadForms(["Free Audit Form"]);
    await post({ ...BODY, form_name: "Free Audit Form" });
    expect(args().create.formName).toBe(PRIORITY_FINDER_FORM_NAME);
    expect(args().create).not.toHaveProperty("isLead");
    expect(JSON.stringify(args().create.payload)).not.toContain("Free Audit Form");
  });

  it("keeps how the visitor reached the site, under the names the website's other forms use", async () => {
    const traffic = {
      Referrer: "https://chatgpt.com/",
      "Landing Page": "https://rightleftagency.com/blog/saas-seo/",
      "UTM Source": "chatgpt.com",
      "UTM Medium": "referral",
      "UTM Campaign": "spring",
      "UTM Term": "saas seo",
      "UTM Content": "sidebar",
      utm_source: "dropped: not one of the quiz's names",
    };
    await post({ ...BODY, fields: { ...BODY.fields, ...traffic } });
    const fields = args().create.fields as { label: string; value: string }[];
    expect(fields).toHaveLength(16);
    expect(fields).toContainEqual({ label: "Referrer", value: "https://chatgpt.com/" });
    expect(fields).toContainEqual({ label: "UTM Campaign", value: "spring" });
    expect(JSON.stringify(args().create)).not.toContain("dropped");
  });

  it("drops fields the quiz does not send, from the entry and from the stored body", async () => {
    await post({ ...BODY, fields: { ...BODY.fields, "Credit Card": "4111 1111 1111 1111", extra: "x".repeat(50) } });
    const stored = JSON.stringify(args().create);
    expect(stored).not.toContain("Credit Card");
    expect(stored).not.toContain("4111");
    expect(args().create.fields).toHaveLength(9);
  });

  it("refuses a quiz without an email or name, or with an id that is not a UUID, listing each problem", async () => {
    const fields: Record<string, string> = { ...BODY.fields };
    delete fields.Email;
    delete fields["Full Name"];
    const response = await post({ ...BODY, submission_id: "abc-123", fields });
    expect(response.status).toBe(422);
    expectCors(response);
    expect(await response.json()).toEqual({
      status: "invalid",
      errors: ["submission_id must be a UUID", "fields.Full Name is required", "fields.Email is required"],
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("accepts JSON sent as text/plain, as sendBeacon sends it", async () => {
    const response = await post(BODY, { "content-type": "text/plain;charset=UTF-8" });
    expect(response.status).toBe(200);
    expect(args().create).toMatchObject({ email: "ada@example.com" });
  });

  it("refuses the quiz while the website forms are switched off, still with CORS headers", async () => {
    readFormsSetting.mockResolvedValue({ mode: "off" });
    const response = await post(BODY);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "disconnected" });
    expectCors(response);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("refuses everything while no origin is allowed", async () => {
    for (const setting of ["", "  ", "null, not a url, https://quiz.example.com/path"]) {
      vi.stubEnv("PRIORITY_FINDER_ORIGINS", setting);
      const response = await post(BODY);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "not-configured" });
      expect(preflight(QUIZ).status).toBe(503);
    }
    expect(upsert).not.toHaveBeenCalled();
  });

  it("answers a resent submission id as a duplicate and leaves the stored entry alone", async () => {
    findUnique.mockResolvedValue({ id: "sub-first" });
    const response = await post(BODY);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "duplicate", id: "sub-first" });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("sends a new entry to First Contact when the quiz is a lead form, then makes its Teamwork card", async () => {
    resetToLeadForms(["saas growth priority finder"]);
    expect((await post(BODY)).status).toBe(200);
    expect(args().create).toMatchObject({ isLead: true, leadColumn: "first-contact", leadTaggedBy: "Lead form (automatic)" });
    expect(ensureLeadCard).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
    await scheduled[0]!();
    expect(ensureLeadCard).toHaveBeenCalledWith(args().create.id);
  });

  it("answers a filled honeypot as if stored, and stores nothing", async () => {
    const response = await post({ ...BODY, fields: { ...BODY.fields, website_url_hp: "https://spam.example.net" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expectCors(response);
    expect(createDb).not.toHaveBeenCalled();
  });

  it("stores an entry whose honeypot is present but empty", async () => {
    expect((await post({ ...BODY, fields: { ...BODY.fields, website_url_hp: "" } })).status).toBe(200);
    expect(upsert).toHaveBeenCalledOnce();
    expect(JSON.stringify(args().create)).not.toContain("website_url_hp");
  });

  it("keeps the 100 KB limit", async () => {
    const response = await post("x".repeat(100_001), { "content-type": "text/plain" });
    expect(response.status).toBe(413);
    expectCors(response);
  });

  function resetToLeadForms(forms: string[]) {
    readLeadForms.mockReset();
    readLeadForms.mockResolvedValue(forms);
  }
});

describe("parsePriorityFinderSubmission", () => {
  const NOW = new Date("2026-12-11T12:00:00Z");

  it("reads the page and the sender's time as a custom form does", () => {
    const parsed = parsePriorityFinderSubmission({ ...BODY, source: "javascript:alert(1)", submitted_at: "2026-12-12T12:00:00Z" }, NOW);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.submission.pageUrl).toBeNull();
    expect(parsed.submission.submittedAt).toBeUndefined();
  });

  it("cuts a long answer to 5000 characters", () => {
    const parsed = parsePriorityFinderSubmission({ ...BODY, fields: { ...BODY.fields, "Action Steps": "a".repeat(6000) } }, NOW);
    expect(parsed.ok && parsed.submission.fields.find((field) => field.label === "Action Steps")?.value).toHaveLength(5000);
  });

  it("names a body whose fields are not an object, and a bad date", () => {
    const parsed = parsePriorityFinderSubmission({ submission_id: ID, fields: "nope", submitted_at: "yesterday" }, NOW);
    expect(parsed).toEqual({
      ok: false,
      errors: ["fields must be an object of field names and answers", "submitted_at is not an ISO 8601 date and time"],
    });
  });
});

describe("allowedOrigins", () => {
  it("keeps bare http(s) origins, forgiving a trailing slash, and ignores anything else", () => {
    expect(allowedOrigins(" https://quiz.example.com/ ,http://localhost:5173,,null,quiz.example.com,https://a.example.com/x,ftp://b.example.com")).toEqual([
      "https://quiz.example.com",
      "http://localhost:5173",
    ]);
    expect(allowedOrigins(undefined)).toEqual([]);
  });
});
