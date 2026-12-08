import { describe, expect, it } from "vitest";
import {
  addQuestion,
  buildAiVisibilityView,
  MAX_QUESTIONS,
  removeQuestion,
  DEFAULT_AI_VISIBILITY_CONFIG,
  mentions,
  ownPage,
  parseAiVisibilityConfig,
  questionId,
  readAnswer,
  type AiCheckResult,
  type StoredCheck,
  type ToolAnswer,
} from "./ai-visibility";

const BRAND = { name: "Right Left Agency", aliases: ["RightLeft Agency"], domain: "rightleftagency.com" };
const DIRECTIVE = { name: "Directive", aliases: ["Directive Consulting"], domain: "directiveconsulting.com" };
const KALUNGI = { name: "Kalungi", aliases: [], domain: "kalungi.com" };

describe("mentions", () => {
  it("finds a multi-word name in any case and spacing", () => {
    expect(mentions("Try **right left agency** for SaaS.", BRAND)).toBe(true);
    expect(mentions("Right Left Agency is good", BRAND)).toBe(true);
    expect(mentions("Right-Left Agency", BRAND)).toBe(true);
  });

  it("matches one-word names only as written, and whole words only", () => {
    expect(mentions("1. Directive – B2B SaaS", DIRECTIVE)).toBe(true);
    expect(mentions("Follow this directive carefully.", DIRECTIVE)).toBe(false);
    expect(mentions("Kalungis and others", KALUNGI)).toBe(false);
  });

  it("counts the domain, with or without www", () => {
    expect(mentions("See https://www.RightLeftAgency.com/seo", BRAND)).toBe(true);
    expect(mentions("notrightleftagency.com.evil", BRAND)).toBe(false);
    expect(mentions("Read blog.rightleftagency.com today.", BRAND)).toBe(true);
    expect(mentions("rightleftagency.com.au", BRAND)).toBe(false);
    expect(mentions("Kalungi_x", KALUNGI)).toBe(false);
  });
});

describe("ownPage", () => {
  it("turns the brand's URLs into paths, dropping queries and adding a trailing slash", () => {
    expect(ownPage("https://www.rightleftagency.com/services/seo?utm_source=chatgpt.com", "rightleftagency.com")).toBe("/services/seo/");
    expect(ownPage("https://rightleftagency.com", "rightleftagency.com")).toBe("/");
    expect(ownPage("https://blog.rightleftagency.com/a/", "rightleftagency.com")).toBe("/a/");
  });

  it("ignores other sites and bad URLs", () => {
    expect(ownPage("https://kalungi.com/x", "rightleftagency.com")).toBeNull();
    expect(ownPage("https://rightleftagency.com.evil.io/", "rightleftagency.com")).toBeNull();
    expect(ownPage("not a url", "rightleftagency.com")).toBeNull();
  });
});

describe("settings", () => {
  it("ships 50 distinct questions and three competitors", () => {
    expect(DEFAULT_AI_VISIBILITY_CONFIG.questions).toHaveLength(50);
    expect(new Set(DEFAULT_AI_VISIBILITY_CONFIG.questions.map((q) => q.id)).size).toBe(50);
    expect(DEFAULT_AI_VISIBILITY_CONFIG.competitors.map((c) => c.name)).toEqual(["Directive", "SimpleTiger", "Kalungi"]);
  });

  it("cleans input: trims, drops blanks and repeats, reads domains from URLs", () => {
    const config = parseAiVisibilityConfig({
      brand: { name: "  Acme  ", aliases: ["Acme", " ACME Inc "], domain: "https://www.acme.com/about" },
      competitors: [{ name: "Acme" }, { name: "Beta", domain: "not a domain" }, { name: "" }],
      questions: [{ text: "Who is best?", topic: "" }, { text: "who   is BEST?", topic: "x" }, { text: "  " }],
    });
    expect(config).toEqual({
      brand: { name: "Acme", aliases: ["ACME Inc"], domain: "acme.com" },
      competitors: [{ name: "Beta", aliases: [], domain: null }],
      questions: [{ id: questionId("Who is best?"), text: "Who is best?", topic: "Other" }],
    });
    expect(parseAiVisibilityConfig({ brand: { name: "" } })).toBeNull();
  });
});

describe("readAnswer", () => {
  it("records who is named and which of the brand's pages are cited", () => {
    const answer = readAnswer(
      "Top picks: Directive, Right Left Agency and others.",
      ["https://rightleftagency.com/seo/", "https://rightleftagency.com/seo/?utm_source=x", "https://kalungi.com/"],
      { brand: BRAND, competitors: [DIRECTIVE, KALUNGI] },
    );
    expect(answer).toEqual({ ok: true, brand: true, competitors: ["Directive"], cited: ["/seo/"], sources: 3 });
  });
});

const yes = (cited: string[] = [], competitors: string[] = []): ToolAnswer => ({ ok: true, brand: true, competitors, cited, sources: 1 });
const no = (competitors: string[] = []): ToolAnswer => ({ ok: true, brand: false, competitors, cited: [], sources: 1 });
const failed: ToolAnswer = { ok: false, error: "timeout", brand: false, competitors: [], cited: [], sources: 0 };

function check(id: string, at: string, answers: Partial<Record<"chatgpt" | "claude", Record<string, ToolAnswer>>>, claudeDown = false): StoredCheck {
  const result: AiCheckResult = {
    version: 1,
    brand: BRAND,
    competitors: [DIRECTIVE],
    questions: [
      { id: "a", text: "Question A", topic: "Agencies" },
      { id: "b", text: "Question B", topic: "Cost" },
    ],
    tools: {
      chatgpt: { status: "ok", model: null, answers: answers.chatgpt ?? {} },
      claude: claudeDown ? { status: "error", model: null, error: "login", answers: {} } : { status: "ok", model: "x", answers: answers.claude ?? {} },
    },
  };
  return { id, at, result };
}

describe("buildAiVisibilityView", () => {
  const checks = [
    check("c1", "2026-10-26T13:00:00Z", { chatgpt: { a: no(["Directive"]), b: no() }, claude: { a: no(), b: no() } }),
    check("c2", "2026-11-02T13:00:00Z", { chatgpt: { a: yes(["/seo/"]), b: no() }, claude: { a: no(["Directive"]), b: failed } }),
    check("c3", "2026-11-09T13:00:00Z", { chatgpt: { a: yes(["/seo/", "/"]), b: yes() }, claude: { a: yes(["/seo/"]), b: no() } }),
  ];

  it("shows the latest check in the period against the last one before it", () => {
    const view = buildAiVisibilityView(checks, { from: "2026-11-01", to: "2026-11-30" }, "2026-11-15");
    expect(view.snapshot).toEqual({ id: "c3", date: "2026-11-09", questions: 2 });
    expect(view.recommended).toBe(2);
    expect(view.baseline).toEqual({ date: "2026-10-26", kind: "before-period", recommended: 0, citedPages: 0 });
    expect(view.checks.map((c) => [c.date, c.recommended])).toEqual([
      ["2026-11-02", 1],
      ["2026-11-09", 2],
    ]);
    expect(view.pages).toEqual([
      { path: "/seo/", answers: 2, tools: ["chatgpt", "claude"] },
      { path: "/", answers: 1, tools: ["chatgpt"] },
    ]);
    expect(view.companies).toEqual([
      { name: "Right Left Agency", isBrand: true, tools: { chatgpt: 2, perplexity: null, claude: 1, gemini: null, "google-ai": null }, total: 2 },
      { name: "Directive", isBrand: false, tools: { chatgpt: 0, perplexity: null, claude: 0, gemini: null, "google-ai": null }, total: 0 },
    ]);
  });

  it("dates each question's first recommendation and sorts the most recommended first", () => {
    const view = buildAiVisibilityView(checks, { from: "2026-11-01", to: "2026-11-30" }, "2026-11-15", () => ({ chatgpt: { a: "Pick Right Left Agency" } }));
    expect(view.questions.map((q) => [q.id, q.score, q.firstRecommended])).toEqual([
      ["a", 2, "2026-11-02"],
      ["b", 1, "2026-11-09"],
    ]);
    expect(view.questions[0]!.excerpts).toEqual({ chatgpt: "Pick Right Left Agency" });
  });

  it("says when tracking started inside the period", () => {
    const view = buildAiVisibilityView(checks, { from: "2026-10-01", to: "2026-11-30" }, "2026-11-15");
    expect(view.baseline?.kind).toBe("tracking-start");
    expect(view.baseline?.date).toBe("2026-10-26");
  });

  it("falls back to the latest earlier check when the period has none, and reports gaps", () => {
    const withGap = [...checks, check("c4", "2026-11-16T13:00:00Z", { chatgpt: { a: yes(), b: failed } }, true)];
    const view = buildAiVisibilityView(withGap, { from: "2026-12-01", to: "2026-12-31" }, "2026-12-03");
    expect(view.snapshot?.id).toBe("c4");
    expect(view.snapshotBeforePeriod).toBe(true);
    expect(view.checks).toEqual([]);
    expect(view.gaps).toEqual([
      { tool: "chatgpt", failed: false, error: null, missing: 1 },
      { tool: "claude", failed: true, error: "login", missing: 2 },
    ]);
    expect(view.questions.find((q) => q.id === "b")!.tools.chatgpt).toBe("none");
  });

  it("is empty before the first check", () => {
    const view = buildAiVisibilityView([], { from: "2026-11-01", to: "2026-11-30" }, "2026-11-15");
    expect(view.snapshot).toBeNull();
    expect(view.trackingSince).toBeNull();
  });
});

describe("addQuestion", () => {
  const config = DEFAULT_AI_VISIBILITY_CONFIG;

  it("adds a cleaned question at the end, under its topic", () => {
    const edit = addQuestion(config, '  “Best SEO agency   for fintech startups”  ', "Industries");
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.question).toEqual({ id: questionId("Best SEO agency for fintech startups"), text: "Best SEO agency for fintech startups", topic: "Industries" });
    expect(edit.config.questions).toHaveLength(config.questions.length + 1);
    expect(edit.config.questions.at(-1)).toEqual(edit.question);
    expect(config.questions).toHaveLength(DEFAULT_AI_VISIBILITY_CONFIG.questions.length);
  });

  it("files a question with no topic under Other", () => {
    const edit = addQuestion(config, "Who builds SaaS pricing pages?", " ");
    expect(edit.ok && edit.question.topic).toBe("Other");
  });

  it("refuses an empty, duplicate or too long question, and a full list", () => {
    expect(addQuestion(config, "   ", "Cost")).toEqual({ ok: false, error: "Type a question first." });
    expect(addQuestion(config, config.questions[0]!.text.toUpperCase(), "Cost")).toEqual({ ok: false, error: "That question is already on the list." });
    expect(addQuestion(config, "x".repeat(301), "Cost").ok).toBe(false);
    const full = { ...config, questions: Array.from({ length: MAX_QUESTIONS }, (_, i) => ({ id: questionId(`q${i}`), text: `q${i}`, topic: "Other" })) };
    expect(addQuestion(full, "One more?", "Other").ok).toBe(false);
  });
});

describe("removeQuestion", () => {
  it("removes the question with that id", () => {
    const target = DEFAULT_AI_VISIBILITY_CONFIG.questions[3]!;
    const edit = removeQuestion(DEFAULT_AI_VISIBILITY_CONFIG, target.id);
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.config.questions.some((question) => question.id === target.id)).toBe(false);
    expect(edit.config.questions).toHaveLength(DEFAULT_AI_VISIBILITY_CONFIG.questions.length - 1);
  });

  it("refuses an unknown id and the last question", () => {
    expect(removeQuestion(DEFAULT_AI_VISIBILITY_CONFIG, "nope").ok).toBe(false);
    const one = { ...DEFAULT_AI_VISIBILITY_CONFIG, questions: DEFAULT_AI_VISIBILITY_CONFIG.questions.slice(0, 1) };
    expect(removeQuestion(one, one.questions[0]!.id).ok).toBe(false);
  });
});
