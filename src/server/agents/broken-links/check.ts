import "server-only";
import { USER_AGENT } from "@/server/site-health/sitemap";
import { createGate, politeFetch, type PoliteGate } from "@/server/site-health/polite-fetch";
import type { LinkCheck } from "./types";

/**
 * Checks links to other websites. Each site gets at most two requests at a
 * time and its own back-off, so a page with many links to one site does not
 * hammer it, and a slow site does not hold up the rest.
 */

const PER_HOST = 2;
const TIMEOUT_MS = 15_000;

/** Node puts the system error code on `cause`: ENOTFOUND means the domain does not exist. */
function failureOf(error: unknown): LinkCheck["failure"] {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return code === "ENOTFOUND" ? "dns" : "network";
}

interface Host {
  gate: PoliteGate;
  active: number;
  waiting: (() => void)[];
}

export function createExternalChecker(deadline: number) {
  const hosts = new Map<string, Host>();

  async function withHost<T>(hostname: string, task: (gate: PoliteGate) => Promise<T>): Promise<T> {
    let host = hosts.get(hostname);
    if (!host) {
      host = { gate: createGate(), active: 0, waiting: [] };
      hosts.set(hostname, host);
    }
    while (host.active >= PER_HOST) await new Promise<void>((resolve) => host.waiting.push(resolve));
    host.active += 1;
    try {
      return await task(host.gate);
    } finally {
      host.active -= 1;
      host.waiting.shift()?.();
    }
  }

  /**
   * HEAD first, as it is light; many sites answer HEAD wrongly (405, 403, 404
   * from a firewall), so any error is asked again with GET before it counts.
   */
  return async function checkExternal(url: string): Promise<LinkCheck> {
    let hostname: string;
    try {
      hostname = new URL(url).hostname.toLowerCase();
    } catch {
      return { status: 0, failure: "network" };
    }
    return withHost(hostname, async (gate) => {
      const request = async (method: "HEAD" | "GET") => {
        const response = await politeFetch(
          gate,
          url,
          {
            method,
            redirect: "follow",
            headers: { "User-Agent": USER_AGENT, Accept: "text/html,*/*;q=0.8" },
            cache: "no-store",
          },
          { retries: 1, deadline, timeoutMs: TIMEOUT_MS },
        );
        await response.body?.cancel().catch(() => undefined);
        return response.status;
      };
      try {
        const head = await request("HEAD");
        if (head < 400) return { status: head, failure: null };
        return { status: await request("GET"), failure: null };
      } catch (error) {
        return { status: 0, failure: failureOf(error) };
      }
    });
  };
}
