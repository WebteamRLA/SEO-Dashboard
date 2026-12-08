import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleElementorWebhook, handleFluentFormsWebhook } from "./webhook";

vi.mock("server-only", () => ({}));
const { createDb } = vi.hoisted(() => ({ createDb: vi.fn() }));
vi.mock("@/server/db/client", () => ({ createDb, releaseDb: async () => {} }));
const { readFormsSetting } = vi.hoisted(() => ({
  readFormsSetting: vi.fn<() => Promise<{ mode: "off" } | { mode: "secret"; secret: string } | null>>(),
}));
vi.mock("./connection", () => ({ readFormsSetting }));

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

describe("Fluent Forms webhook", () => {
  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<{ id: string }>>>;

  beforeEach(() => {
    vi.stubEnv("FLUENT_FORMS_WEBHOOK_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    readFormsSetting.mockReset();
    readFormsSetting.mockResolvedValue(null);
    upsert = vi.fn(async () => ({ id: "sub-1" }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert } });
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

  let upsert: ReturnType<typeof vi.fn<(args: UpsertArgs) => Promise<{ id: string }>>>;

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
    upsert = vi.fn(async () => ({ id: "sub-2" }));
    createDb.mockReset();
    createDb.mockReturnValue({ formSubmission: { upsert } });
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
