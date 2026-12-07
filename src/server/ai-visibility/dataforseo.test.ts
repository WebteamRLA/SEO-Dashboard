import { describe, expect, it } from "vitest";
import { DataForSeoError, parseAnswer, pickModel, requestFor } from "./dataforseo";

const ok = (result: unknown[]) => ({ status_code: 20000, status_message: "Ok.", cost: 0.012, tasks: [{ status_code: 20000, cost: 0.012, result }] });

describe("requestFor", () => {
  it("asks ChatGPT through the scraper and the others with web search on", () => {
    expect(requestFor("chatgpt", "Q?", null)).toEqual({
      path: "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced",
      body: [{ keyword: "Q?", location_code: 2840, language_code: "en", force_web_search: true }],
    });
    expect(requestFor("claude", "Q?", "claude-sonnet-4-6").body).toEqual([
      { user_prompt: "Q?", model_name: "claude-sonnet-4-6", web_search: true, force_web_search: true, web_search_country_iso_code: "US" },
    ]);
    expect(requestFor("google-ai", "Q?", null).path).toBe("/v3/serp/google/ai_mode/live/advanced");
  });
});

describe("parseAnswer", () => {
  it("reads an LLM Responses answer and its cited sources", () => {
    const body = ok([
      {
        model_name: "claude-sonnet-4-6",
        items: [
          {
            type: "message",
            sections: [
              { type: "text", text: "Consider Right Left Agency.", annotations: [{ title: "RLA", url: "https://rightleftagency.com/seo/" }] },
              { type: "text", text: "Also Kalungi.", annotations: null },
            ],
          },
        ],
        search_results: [{ url: "https://ignored.example/" }],
      },
    ]);
    expect(parseAnswer("claude", body)).toEqual({
      text: "Consider Right Left Agency.\n\nAlso Kalungi.",
      sources: ["https://rightleftagency.com/seo/"],
      model: "claude-sonnet-4-6",
      cost: 0.012,
    });
  });

  it("counts Perplexity's search results as its sources", () => {
    const body = ok([{ items: [{ type: "message", sections: [{ type: "text", text: "A", annotations: [] }] }], search_results: [{ url: "https://a.com/" }] }]);
    expect(parseAnswer("perplexity", body).sources).toEqual(["https://a.com/"]);
  });

  it("reads the ChatGPT scraper's markdown and sources", () => {
    const body = ok([
      {
        model: "gpt-4o",
        markdown: "**Directive** is popular.",
        sources: [{ type: "chat_gpt_source", url: "https://directiveconsulting.com/" }],
        items: [{ type: "chat_gpt_text", markdown: "x", sources: [{ url: "https://rightleftagency.com/" }] }],
      },
    ]);
    expect(parseAnswer("chatgpt", body)).toEqual({
      text: "**Directive** is popular.",
      sources: ["https://directiveconsulting.com/", "https://rightleftagency.com/"],
      model: "gpt-4o",
      cost: 0.012,
    });
  });

  it("reads Google AI Mode's overview and its references, and treats no overview as an empty answer", () => {
    const body = ok([
      {
        items: [
          {
            type: "ai_overview",
            markdown: "Agencies include Kalungi.",
            items: [{ type: "ai_overview_element", references: [{ type: "ai_overview_reference", url: "https://kalungi.com/" }], links: [{ url: "https://x.com/" }] }],
          },
          { type: "organic", url: "https://not-a-reference.com/" },
        ],
      },
    ]);
    expect(parseAnswer("google-ai", body)).toMatchObject({ text: "Agencies include Kalungi.", sources: ["https://kalungi.com/"] });
    expect(parseAnswer("google-ai", ok([]))).toMatchObject({ text: "", sources: [] });
  });

  it("raises DataForSEO's own message on a failed request or task", () => {
    expect(() => parseAnswer("claude", { status_code: 40100, status_message: "Not authorized." })).toThrow(new DataForSeoError("DataForSEO: Not authorized."));
    expect(() => parseAnswer("claude", { status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field: 'model_name'." }] })).toThrow(
      "Invalid Field",
    );
    expect(() => parseAnswer("claude", ok([]))).toThrow("no answer");
    expect(() => parseAnswer("chatgpt", ok([{ markdown: "  " }]))).toThrow("empty answer");
  });
});

describe("pickModel", () => {
  it("picks the newest web-search model of the family, skipping dated snapshots", () => {
    const models = ok([
      { model_name: "claude-sonnet-4-5", web_search_supported: true },
      { model_name: "claude-sonnet-4-6", web_search_supported: true },
      { model_name: "claude-sonnet-4-5-20250929", web_search_supported: true },
      { model_name: "claude-sonnet-4-20250514", web_search_supported: true },
      { model_name: "claude-opus-5", web_search_supported: true },
      { model_name: "claude-sonnet-5", web_search_supported: false },
    ]);
    expect(pickModel("claude", models)).toBe("claude-sonnet-4-6");
    expect(
      pickModel(
        "gemini",
        ok([
          { model_name: "gemini-2.0-flash", web_search_supported: true },
          { model_name: "gemini-2.5-flash", web_search_supported: true },
          { model_name: "gemini-2.5-flash-lite", web_search_supported: true },
        ]),
      ),
    ).toBe("gemini-2.5-flash");
  });

  it("falls back when the list cannot be read", () => {
    expect(pickModel("claude", null)).toBe("claude-sonnet-4-5");
  });
});
