import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleTeamworkWebhook, taskIdFrom } from "./webhook";

vi.mock("server-only", () => ({}));
const { pullLeadCard } = vi.hoisted(() => ({ pullLeadCard: vi.fn(async () => true) }));
vi.mock("./lead-cards", () => ({ pullLeadCard }));

const TOKEN = "test-webhook-token";

function post(body: string, signature = createHmac("sha256", TOKEN).update(body).digest("hex")) {
  return handleTeamworkWebhook(
    new Request("https://seo.example.com/api/teamwork/webhook", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "x-projects-signature": signature },
    }),
  );
}

describe("taskIdFrom", () => {
  it("reads the card id from each payload shape", () => {
    expect(taskIdFrom({ event: "TASK.MOVED", task: { id: 123 } })).toBe(123);
    expect(taskIdFrom({ event: "TASK.UPDATED", objectId: "456" })).toBe(456);
    expect(taskIdFrom({ taskId: 789 })).toBe(789);
    expect(taskIdFrom({ project: { id: 1 } })).toBeNull();
    expect(taskIdFrom(null)).toBeNull();
  });
});

describe("Teamwork webhook", () => {
  beforeEach(() => {
    vi.stubEnv("TEAMWORK_WEBHOOK_TOKEN", TOKEN);
    vi.spyOn(console, "error").mockImplementation(() => {});
    pullLeadCard.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("updates the lead for a signed task event", async () => {
    const response = await post(JSON.stringify({ event: "TASK.MOVED", task: { id: 321 } }));
    expect(response.status).toBe(200);
    expect(pullLeadCard).toHaveBeenCalledWith(321);
  });

  it("accepts an older form-encoded payload", async () => {
    const response = await post("event=TASK.MOVED&objectId=654");
    expect(response.status).toBe(200);
    expect(pullLeadCard).toHaveBeenCalledWith(654);
  });

  it("rejects a wrong or missing signature", async () => {
    const body = JSON.stringify({ task: { id: 1 } });
    expect((await post(body, "0".repeat(64))).status).toBe(401);
    expect((await post(body, "")).status).toBe(401);
    expect(pullLeadCard).not.toHaveBeenCalled();
  });

  it("refuses everything when no token is configured", async () => {
    vi.stubEnv("TEAMWORK_WEBHOOK_TOKEN", "");
    expect((await post(JSON.stringify({ task: { id: 1 } }))).status).toBe(503);
  });

  it("ignores events that are not about a card", async () => {
    const response = await post(JSON.stringify({ event: "PROJECT.UPDATED", project: { id: 9 } }));
    expect(response.status).toBe(200);
    expect(pullLeadCard).not.toHaveBeenCalled();
  });

  it("answers 500 so Teamwork retries when the update fails", async () => {
    pullLeadCard.mockRejectedValueOnce(new Error("db down"));
    expect((await post(JSON.stringify({ task: { id: 2 } }))).status).toBe(500);
  });
});
