import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleCustomHtmlWebhook, handleElementorWebhook, handleFluentFormsWebhook } from "./webhook";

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
const { relabelSubmission } = vi.hoisted(() => ({ relabelSubmission: vi.fn<(id: string, form: unknown) => Promise<void>>() }));
vi.mock("./relabel", () => ({ relabelSubmission }));
// The webhook makes the Teamwork card after replying: the tests run that work by hand.
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => scheduled.push(task) }));

const SECRET = "test-secret-value";
const URL_BASE = "https://seo.rightleftagency.com/api/leads/fluent-forms";

function post(body: string, headers: Record<string, string> = {}, url = URL_BASE) {
  return handleFluentFormsWebhook(
    new Request(url, {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "x-webhook-secret": SECRET, ...headers },
    }),
  );
}

// Made-up people only: this repository is public.
const ENTRY = JSON.stringify({ names: { first_name: "Ada", last_name: "Example" }, email: "ada@example.com", message: "Hi" });

interface UpsertArgs {
  where: { entryKey: string };
  create: Record<string, unknown>;
  update: Record<string, unknown>;
}

type Saved = { id: string; isLead: boolean; teamworkTaskId: number | null };
const findUnique = vi.fn<() => Promise<{ id: string; payload?: unknown } | null>>();

function resetLeadForms(forms: string[] = []) {
  readLeadForms.mockReset();
  readLeadForms.mockResolvedValue(forms);
  relabelSubmission.mockReset();
  relabelSubmission.mockResolvedValue(undefined);
  ensureLeadCard.mockReset();
  ensureLeadCard.mockResolvedValue(undefined);
  scheduled.length = 0;
  findUnique.mockReset();
  findUnique.mockResolvedValue(null);
}

describe("Fluent Forms webhook", () => {
  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<Saved>>>;

  beforeEach(() => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    upsert = vi.fn(async (args: UpsertArgs) => ({ id: "sub-1", isLead: args.create.isLead === true, teamworkTaskId: null }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert, findUnique } });
    resetLeadForms();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses the secret created on the dashboard instead of the server setting", async () => {
    readFormsSetting.mockResolvedValue({ mode: "secret", secret: "dashboard-secret" });
    expect((await post(ENTRY)).status).toBe(401);
    expect((await post(ENTRY, { "x-webhook-secret": "dashboard-secret" })).status).toBe(200);
  });

  it("refuses every form while the website forms are disconnected", async () => {
    readFormsSetting.mockResolvedValue({ mode: "off" });
    const response = await post(ENTRY);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "disconnected" });
    expect(response.headers.get("retry-after")).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("stores a submission, named by the ?form= parameter", async () => {
    const response = await post(ENTRY, {}, `${URL_BASE}?form=Contact%20Us%20Form`);
    expect(response.status).toBe(200);
    const args = upsert.mock.calls[0]?.[0] as UpsertArgs;
    expect(args.create).toMatchObject({ formName: "Contact Us Form", name: "Ada Example", email: "ada@example.com", message: "Hi" });
    expect(args.where.entryKey).toMatch(/^fluentforms:content:[0-9a-f]{64}$/);
  });

  it("gives a resend of the same entry the same key", async () => {
    await post(ENTRY);
    await post(ENTRY);
    const [first, second] = upsert.mock.calls.map((call) => (call[0] as UpsertArgs).where.entryKey);
    expect(first).toBe(second);
  });

  it("accepts a form-encoded body", async () => {
    const response = await post("email=ada%40example.com&message=Hello", {
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(response.status).toBe(200);
    expect((upsert.mock.calls[0]?.[0] as UpsertArgs).create).toMatchObject({ email: "ada@example.com" });
  });

  it("rejects a wrong or missing secret", async () => {
    expect((await post(ENTRY, { "x-webhook-secret": "wrong" })).status).toBe(401);
    expect((await post(ENTRY, { "x-webhook-secret": "" })).status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("refuses everything when no secret is configured", async () => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", "");
    expect((await post(ENTRY)).status).toBe(503);
  });

  it("rejects bad bodies", async () => {
    expect((await post("{not json")).status).toBe(400);
    expect((await post("[1,2]")).status).toBe(400);
    expect((await post(JSON.stringify({ _wp_http_referer: "/x/" }))).status).toBe(422);
    expect((await post("x".repeat(100_001), { "content-type": "text/plain" })).status).toBe(413);
  });

  it("stores the visitor's source with the entry, never as an answer, and keeps the entry's key", async () => {
    const visit = JSON.stringify({ v: 1, first: { ref: "chatgpt.com", page: "/" }, last: { ref: "chatgpt.com", page: "/" } });
    await post(ENTRY);
    await post(JSON.stringify({ ...JSON.parse(ENTRY), rla_visit_source: visit }));
    const [plain, tracked] = upsert.mock.calls.map((call) => call[0] as UpsertArgs);
    expect(tracked!.where.entryKey).toBe(plain!.where.entryKey);
    expect(tracked!.create.payload).toMatchObject({ rla_visit_source: visit });
    expect(JSON.stringify(tracked!.create.fields)).not.toContain("chatgpt");
  });

  it("keeps the first delivery's visit source when an entry is resent", async () => {
    findUnique.mockResolvedValue({ id: "sub-1", payload: { email: "ada@example.com", rla_visit_source: "first" } });
    await post(JSON.stringify({ ...JSON.parse(ENTRY), rla_visit_source: "admin" }));
    expect((upsert.mock.calls[0]?.[0] as UpsertArgs).update.payload).toMatchObject({ rla_visit_source: "first" });
    upsert.mockClear();
    findUnique.mockResolvedValue({ id: "sub-1", payload: { email: "ada@example.com" } });
    await post(JSON.stringify({ ...JSON.parse(ENTRY), rla_visit_source: "late" }));
    expect((upsert.mock.calls[0]?.[0] as UpsertArgs).update.payload).toMatchObject({ rla_visit_source: "late" });
  });

  it("answers 500 without the body in the log when the database fails", async () => {
    upsert.mockRejectedValueOnce(new Error("db down"));
    const response = await post(ENTRY);
    expect(response.status).toBe(500);
    expect(JSON.stringify((console.error as unknown as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("ada@example.com");
  });
});

describe("Elementor webhook", () => {
  const ELEMENTOR_URL = "https://seo.rightleftagency.com/api/leads/elementor";
  // What Elementor Pro posts with "Advanced Data" on. Made-up person.
  const BODY = new URLSearchParams({
    "form[id]": "a1b2c3d",
    "form[name]": "Contact Form",
    "fields[name][id]": "name",
    "fields[name][type]": "text",
    "fields[name][title]": "Name",
    "fields[name][value]": "Ada Example",
    "fields[email][id]": "email",
    "fields[email][type]": "email",
    "fields[email][title]": "Email",
    "fields[email][value]": "ada@example.com",
    "meta[page_url][title]": "Page URL",
    "meta[page_url][value]": "https://rightleftagency.com/contact/",
    "meta[remote_ip][title]": "Remote IP",
    "meta[remote_ip][value]": "192.0.2.10",
  }).toString();

  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<Saved>>>;

  function send(headers: Record<string, string> = {}) {
    return handleElementorWebhook(
      new Request(ELEMENTOR_URL, {
        method: "POST",
        body: BODY,
        headers: { "content-type": "application/x-www-form-urlencoded", "x-webhook-secret": SECRET, ...headers },
      }),
    );
  }

  beforeEach(() => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    upsert = vi.fn(async (args: UpsertArgs) => ({ id: "sub-2", isLead: args.create.isLead === true, teamworkTaskId: null }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert, findUnique } });
    resetLeadForms();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("stores an Advanced Data entry under an elementor key", async () => {
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", id: "sub-2" });
    const args = upsert.mock.calls[0]?.[0] as UpsertArgs;
    expect(args.where.entryKey).toMatch(/^elementor:content:[0-9a-f]{64}$/);
    expect(args.create).toMatchObject({
      formName: "Contact Form",
      name: "Ada Example",
      email: "ada@example.com",
      pageUrl: "https://rightleftagency.com/contact/",
    });
    expect(JSON.stringify(args.create.payload)).not.toContain("192.0.2.10");
  });

  it("reads the visitor's source the website adds to the body, and keeps it out of the answers", async () => {
    const visit = JSON.stringify({ v: 1, first: { ref: "clutch.co", page: "/" }, last: { ref: "clutch.co", page: "/" } });
    const response = await handleElementorWebhook(
      new Request(ELEMENTOR_URL, {
        method: "POST",
        body: `${BODY}&rla_visit_source=${encodeURIComponent(visit)}`,
        headers: { "content-type": "application/x-www-form-urlencoded", "x-webhook-secret": SECRET },
      }),
    );
    expect(response.status).toBe(200);
    const args = upsert.mock.calls[0]?.[0] as UpsertArgs;
    expect(args.create.payload).toMatchObject({ rla_visit_source: visit });
    expect(args.create.fields).toEqual([
      { label: "Name", value: "Ada Example" },
      { label: "Email", value: "ada@example.com" },
    ]);
  });

  it("uses the same secret as Fluent Forms", async () => {
    expect((await send({ "x-webhook-secret": "wrong" })).status).toBe(401);
    expect((await send({ "x-webhook-secret": "" })).status).toBe(401);
    readFormsSetting.mockResolvedValue({ mode: "secret", secret: "dashboard-secret" });
    expect((await send()).status).toBe(401);
    expect((await send({ "x-webhook-secret": "dashboard-secret" })).status).toBe(200);
    readFormsSetting.mockResolvedValue({ mode: "off" });
    expect((await send({ "x-webhook-secret": "dashboard-secret" })).status).toBe(503);
  });
});

describe("Lead forms", () => {
  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<Saved>>>;
  const LEAD_URL = `${URL_BASE}?form=Free%20Audit%20Form`;
  const args = () => upsert.mock.calls[0]?.[0] as UpsertArgs;
  const created = () => args().create;

  beforeEach(() => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    // Like the database: a created row comes back with the id the request chose.
    upsert = vi.fn(async (args: UpsertArgs) => ({ id: args.create.id as string, isLead: args.create.isLead === true, teamworkTaskId: null }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert, findUnique } });
    resetLeadForms(["free audit form"]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("stores a new entry from a lead form as a lead in First Contact, then makes its Teamwork card", async () => {
    expect((await post(ENTRY, {}, LEAD_URL)).status).toBe(200);
    expect(created()).toMatchObject({ isLead: true, leadTaggedBy: "Lead form (automatic)", leadColumn: "first-contact" });
    expect(created().leadTaggedAt).toBeInstanceOf(Date);
    // A resend never changes what the team decided.
    expect((upsert.mock.calls[0]?.[0] as UpsertArgs).update).not.toHaveProperty("isLead");
    // The card is made after the reply, not before it.
    expect(ensureLeadCard).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
    await scheduled[0]!();
    expect(ensureLeadCard).toHaveBeenCalledWith(args().create.id);
  });

  it("reads the form's questions before making the card, so the card has them", async () => {
    const entry = { ...JSON.parse(ENTRY), __submission: { id: 9, form_id: 7, source_url: "https://rightleftagency.com/name-your-own-price/?utm_source=x" } };
    await post(JSON.stringify(entry), {}, LEAD_URL);
    await scheduled[0]!();
    expect(relabelSubmission.mock.calls[0]?.slice(0, 2)).toEqual([
      args().create.id,
      { formId: "7", pageUrl: "https://rightleftagency.com/name-your-own-price/" },
    ]);
    expect(relabelSubmission.mock.invocationCallOrder[0]).toBeLessThan(ensureLeadCard.mock.invocationCallOrder[0]!);
  });

  it("reads the questions of an entry that is not a lead, without a card", async () => {
    const entry = { ...JSON.parse(ENTRY), __submission: { form_id: 1, source_url: "https://rightleftagency.com/support/" } };
    await post(JSON.stringify(entry), {}, `${URL_BASE}?form=Support`);
    await scheduled[0]!();
    expect(relabelSubmission).toHaveBeenCalledOnce();
    expect(ensureLeadCard).not.toHaveBeenCalled();
  });

  it("makes one card when two copies of the same entry arrive at once", async () => {
    // Both copies saw no row; the other copy created it first, so this upsert updated that row.
    upsert.mockImplementationOnce(async () => ({ id: "made-by-the-other-copy", isLead: true, teamworkTaskId: null }));
    expect((await post(ENTRY, {}, LEAD_URL)).status).toBe(200);
    expect(scheduled).toHaveLength(0);
  });

  it("leaves entries from other forms alone", async () => {
    await post(ENTRY, {}, `${URL_BASE}?form=Newsletter`);
    expect(created()).not.toHaveProperty("isLead");
    expect(scheduled).toHaveLength(0);
  });

  it("does not make a lead of a resent entry", async () => {
    findUnique.mockResolvedValue({ id: "sub-3" });
    await post(ENTRY, {}, LEAD_URL);
    expect(created()).not.toHaveProperty("isLead");
    expect(scheduled).toHaveLength(0);
  });

  it("does not make a lead of spam", async () => {
    await post(JSON.stringify({ email: "spam@example.com", message: "Buy", __submission: { status: "spam" } }), {}, LEAD_URL);
    expect(created()).toMatchObject({ spam: true });
    expect(created()).not.toHaveProperty("isLead");
    expect(scheduled).toHaveLength(0);
  });

  it("matches the form name without caring about capitals", async () => {
    await post(ENTRY, {}, `${URL_BASE}?form=FREE%20AUDIT%20FORM`);
    expect(created()).toMatchObject({ isLead: true });
  });

  it("still stores the entry when the lead forms cannot be read", async () => {
    readLeadForms.mockRejectedValue(new Error("db hiccup"));
    expect((await post(ENTRY, {}, LEAD_URL)).status).toBe(200);
    expect(created()).not.toHaveProperty("isLead");
  });

  it("works for Elementor forms by the name Elementor sends", async () => {
    resetLeadForms(["Contact Form"]);
    const body =
      "form%5Bname%5D=Contact%20Form&fields%5Bemail%5D%5Bid%5D=email&fields%5Bemail%5D%5Btype%5D=email" +
      "&fields%5Bemail%5D%5Btitle%5D=Email&fields%5Bemail%5D%5Bvalue%5D=ada%40example.com";
    const response = await handleElementorWebhook(
      new Request("https://seo.rightleftagency.com/api/leads/elementor", {
        method: "POST",
        body,
        headers: { "content-type": "application/x-www-form-urlencoded", "x-webhook-secret": SECRET },
      }),
    );
    expect(response.status).toBe(200);
    expect(created()).toMatchObject({ isLead: true, formName: "Contact Form" });
    expect(scheduled).toHaveLength(1);
  });
});

describe("Custom HTML webhook", () => {
  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<Saved>>>;
  const args = () => upsert.mock.calls[0]?.[0] as UpsertArgs;
  const HTML_URL = "https://seo.rightleftagency.com/api/leads/html";
  const BODY = {
    submission_id: "3f9c2b1e-8a4d-4c7e-9b1a-2d5e6f708192",
    form_name: "Free Audit Form",
    source: "https://rightleftagency.com/free-audit/",
    submitted_at: "2026-12-10T09:30:00Z",
    fields: { Name: "Ada Example", Email: "Ada@Example.com", Services: ["SEO", "PPC"], Message: "Hello" },
  };

  function send(body: unknown, headers: Record<string, string> = {}) {
    return handleCustomHtmlWebhook(
      new Request(HTML_URL, {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
        headers: { "content-type": "application/json", "x-webhook-secret": SECRET, ...headers },
      }),
    );
  }

  beforeEach(() => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    upsert = vi.fn(async (call: UpsertArgs) => ({ id: call.create.id as string, isLead: call.create.isLead === true, teamworkTaskId: null }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert, findUnique } });
    resetLeadForms();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("stores an entry under its submission id, with every answer, the page and the sender's time", async () => {
    const response = await send(BODY);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expect(args().where.entryKey).toBe("html:3f9c2b1e-8a4d-4c7e-9b1a-2d5e6f708192");
    expect(args().create).toMatchObject({
      entryId: "3f9c2b1e-8a4d-4c7e-9b1a-2d5e6f708192",
      formName: "Free Audit Form",
      name: "Ada Example",
      email: "ada@example.com",
      message: "Hello",
      pageUrl: "https://rightleftagency.com/free-audit/",
      submittedAt: new Date("2026-12-10T09:30:00Z"),
      fields: [
        { label: "Name", value: "Ada Example" },
        { label: "Email", value: "Ada@Example.com" },
        { label: "Services", value: "SEO, PPC" },
        { label: "Message", value: "Hello" },
      ],
    });
  });

  it("makes no lead or Teamwork card for a form that is not a lead form", async () => {
    await send(BODY);
    expect(args().create).not.toHaveProperty("isLead");
    expect(scheduled).toHaveLength(0);
    expect(ensureLeadCard).not.toHaveBeenCalled();
  });

  it("sends a new entry from a lead form to First Contact, then makes its Teamwork card", async () => {
    resetLeadForms(["free audit form"]);
    await send(BODY);
    expect(args().create).toMatchObject({ isLead: true, leadColumn: "first-contact" });
    expect(scheduled).toHaveLength(1);
    await scheduled[0]!();
    expect(ensureLeadCard).toHaveBeenCalledOnce();
  });

  it("makes no second card for a retry of a lead form's entry", async () => {
    resetLeadForms(["Free Audit Form"]);
    findUnique.mockResolvedValue({ id: "sub-first" });
    expect(await (await send(BODY)).json()).toEqual({ status: "duplicate", id: "sub-first" });
    expect(scheduled).toHaveLength(0);
  });

  it("answers a resent submission id as a duplicate and leaves the stored entry alone", async () => {
    findUnique.mockResolvedValue({ id: "sub-first" });
    const response = await send({ ...BODY, fields: { Email: "changed@example.com" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "duplicate", id: "sub-first" });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("stores one entry when two copies arrive at once", async () => {
    upsert.mockImplementationOnce(async () => ({ id: "made-by-the-other-copy", isLead: false, teamworkTaskId: null }));
    const response = await send(BODY);
    expect(await response.json()).toEqual({ status: "duplicate", id: "made-by-the-other-copy" });
    expect(args().update).toEqual({});
  });

  it("answers a unique-key race as a duplicate", async () => {
    upsert.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await (await send(BODY)).json()).toEqual({ status: "duplicate" });
  });

  it("lists every problem with a malformed body, and stores nothing", async () => {
    const response = await send({ form_name: "", fields: "nope" });
    expect(response.status).toBe(422);
    const json = (await response.json()) as { status: string; errors: string[] };
    expect(json.status).toBe("invalid");
    expect(json.errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/^submission_id /), expect.stringMatching(/^form_name /), expect.stringMatching(/^fields /)]),
    );
    expect(upsert).not.toHaveBeenCalled();
  });

  it("refuses a body without answers", async () => {
    const response = await send({ ...BODY, fields: { Email: "", Phone: null } });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ status: "invalid", errors: ["fields has no answers"] });
  });

  it("rejects a wrong secret and a body that is not JSON", async () => {
    expect((await send(BODY, { "x-webhook-secret": "wrong" })).status).toBe(401);
    expect((await send("{not json")).status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("asks the sender to retry later when the database fails", async () => {
    upsert.mockRejectedValueOnce(new Error("db down"));
    const response = await send(BODY);
    expect(response.status).toBe(500);
    expect(response.headers.get("retry-after")).toBe("60");
  });
});
