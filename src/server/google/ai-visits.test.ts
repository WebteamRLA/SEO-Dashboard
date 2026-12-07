import { describe, expect, it } from "vitest";
import { aiToolOf, parseAiVisits } from "./ai-visits";

const row = (source: string, range: string, sessions: number) => ({
  dimensionValues: [{ value: source }, { value: range }],
  metricValues: [{ value: String(sessions) }],
});

describe("AI visits", () => {
  it("names the assistant behind a session source", () => {
    expect(aiToolOf("chatgpt.com")).toBe("ChatGPT");
    expect(aiToolOf("openai")).toBe("ChatGPT");
    expect(aiToolOf("www.perplexity.ai")).toBe("Perplexity");
    expect(aiToolOf("gemini.google.com")).toBe("Gemini");
    expect(aiToolOf("claude.ai")).toBe("Claude");
    expect(aiToolOf("edgeservices.bing.com")).toBe("Copilot");
    expect(aiToolOf("deepseek.com")).toBe("Other AI tools");
    expect(aiToolOf("google")).toBeNull();
  });

  it("adds sources per assistant for both periods, most visits first", () => {
    const parsed = parseAiVisits({
      rows: [
        row("chatgpt.com", "current", 30),
        row("chatgpt", "current", 2),
        row("perplexity.ai", "current", 5),
        row("claude.ai", "previous", 4),
        row("chatgpt.com", "previous", 10),
        row("google", "current", 900),
      ],
    });
    expect(parsed).toEqual({
      totals: { current: 37, previous: 14 },
      tools: [
        { tool: "ChatGPT", visits: 32, previous: 10 },
        { tool: "Perplexity", visits: 5, previous: 0 },
      ],
    });
  });
});
