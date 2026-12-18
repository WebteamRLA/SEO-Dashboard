import { afterEach, describe, expect, it, vi } from "vitest";
import { createGate, politeFetch, retryDelay } from "./polite-fetch";

describe("retryDelay", () => {
  it("uses Retry-After seconds, capped at 15 s", () => {
    expect(retryDelay("3", 0)).toBe(3000);
    expect(retryDelay("120", 0)).toBe(15_000);
  });

  it("reads a Retry-After date", () => {
    const now = Date.parse("2026-12-18T10:00:00Z");
    expect(retryDelay("Fri, 18 Dec 2026 10:00:05 GMT", 0, now)).toBe(5000);
  });

  it("backs off 2 s, 4 s, 8 s without a header", () => {
    expect([0, 1, 2].map((attempt) => retryDelay(null, attempt))).toEqual([2000, 4000, 8000]);
  });
});

describe("politeFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks again after a 429 and returns the good answer", async () => {
    const answers = [new Response("", { status: 429, headers: { "retry-after": "0" } }), new Response("ok", { status: 200 })];
    const fetchMock = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetchMock);
    const response = await politeFetch(createGate(), "https://x.test/", {});
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after the retries and returns the 429", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 429, headers: { "retry-after": "0" } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await politeFetch(createGate(), "https://x.test/", {}, { retries: 2 });
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not wait past the deadline", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 429, headers: { "retry-after": "10" } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await politeFetch(createGate(), "https://x.test/", {}, { deadline: Date.now() + 1000 });
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
