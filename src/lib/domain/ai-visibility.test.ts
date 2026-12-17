import { describe, expect, it } from "vitest";
import {
  addCompetitor,
  AI_TOOL_IDS,
  buildAiVisibilityView,
  buildQuestionPrompt,
  DEFAULT_AI_VISIBILITY_CONFIG,
  expectedCheckCost,
  GENERATED_QUESTION_COUNT,
  MAX_COMPETITORS,

  MAX_PROMPT_CHARS,
  mentions,
  ownPage,
  parseAiVisibilityConfig,
  parseGeneratedQuestions,
  questionId,
  readAnswer,
  readStoredResult,
  removeCompetitor,
  setGeneratedQuestions,
  setQuestion,
  type AiCheckResult,
  type AiCheckResultV1,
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
  it("ships one question per AI tool and three competitors", () => {
    expect(DEFAULT_AI_VISIBILITY_CONFIG.questions.map((q) => q.tool)).toEqual(AI_TOOL_IDS);
    expect(new Set(DEFAULT_AI_VISIBILITY_CONFIG.questions.map((q) => q.id)).size).toBe(5);
    expect(DEFAULT_AI_VISIBILITY_CONFIG.competitors.map((c) => c.name)).toEqual(["Directive", "SimpleTiger", "Kalungi"]);
  });

  it("cleans input: trims, keeps one question per known tool, reads domains from URLs", () => {
    const config = parseAiVisibilityConfig({
      brand: { name: "  Acme  ", aliases: ["Acme", " ACME Inc "], domain: "https://www.acme.com/about" },
      competitors: [{ name: "Acme" }, { name: "Beta", domain: "not a domain" }, { name: "" }],
      questions: [
        { tool: "claude", text: "  Who   is best? " },
        { tool: "claude", text: "A second one" },
        { tool: "chatgpt", text: "Top agency?" },
        { tool: "gemini", text: "  " },
        { tool: "bing", text: "Unknown tool" },
        { text: "No tool" },
        null,
      ],
    });
    expect(config).toEqual({
      brand: { name: "Acme", aliases: ["ACME Inc"], domain: "acme.com" },
      competitors: [{ name: "Beta", aliases: [], domain: null }],
      questions: [
        { id: questionId("Top agency?"), text: "Top agency?", tool: "chatgpt" },
        { id: questionId("Who is best?"), text: "Who is best?", tool: "claude" },
      ],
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

/** A check asking ChatGPT question "a" and Claude question "b". Null: the tool failed. */
function check(id: string, at: string, chatgpt: ToolAnswer | null, claude: ToolAnswer | null): StoredCheck {
  const run = (question: string, answer: ToolAnswer | null) =>
    answer ? { status: "ok" as const, model: null, answers: { [question]: answer } } : { status: "error" as const, model: null, error: "Out of credit.", answers: {} };
  const result: AiCheckResult = {
    version: 2,
    brand: BRAND,
    competitors: [DIRECTIVE],
    questions: [
      { id: "a", text: "Question A", tool: "chatgpt" },
      { id: "b", text: "Question B", tool: "claude" },
    ],
    tools: { chatgpt: run("a", chatgpt), claude: run("b", claude) },
  };
  return { id, at, result };
}

describe("buildAiVisibilityView", () => {
  const checks = [
    check("c1", "2026-10-26T13:00:00Z", no(["Directive"]), no()),
    check("c2", "2026-11-02T13:00:00Z", yes(["/seo/"]), null),
    check("c3", "2026-11-09T13:00:00Z", yes(["/seo/", "/"]), yes(["/seo/"], ["Directive"])),
  ];
  const november = { from: "2026-11-01", to: "2026-11-30" };

  it("counts one recommendation per tool, against the last check before the period", () => {
    const view = buildAiVisibilityView(checks, november, "2026-11-15");
    expect(view.snapshot).toEqual({ id: "c3", date: "2026-11-09", questions: 2 });
    expect(view.recommended).toBe(2);
    expect(view.baseline).toEqual({ date: "2026-10-26", kind: "before-period", recommended: 0, citedPages: 0 });
    expect(view.checks.map((c) => [c.date, c.recommended])).toEqual([
      ["2026-11-02", 1],
      ["2026-11-09", 2],
    ]);
    expect(view.pages).toEqual([
      { path: "/seo/", tools: ["chatgpt", "claude"] },
      { path: "/", tools: ["chatgpt"] },
    ]);
    expect(view.companies).toEqual([
      { name: "Right Left Agency", isBrand: true, tools: { chatgpt: 1, perplexity: null, claude: 1, gemini: null, "google-ai": null }, total: 2 },
      { name: "Directive", isBrand: false, tools: { chatgpt: 0, perplexity: null, claude: 1, gemini: null, "google-ai": null }, total: 1 },
    ]);
    expect(view.gaps).toEqual([]);
  });

  it("gives each question its tool's verdict, answer and first recommendation", () => {
    const view = buildAiVisibilityView(checks, november, "2026-11-15", () => ({ chatgpt: { a: "Pick Right Left Agency" } }));
    expect(view.questions).toEqual([
      { id: "a", text: "Question A", tool: "chatgpt", verdict: "yes", excerpt: "Pick Right Left Agency", competitors: [], firstRecommended: "2026-11-02" },
      { id: "b", text: "Question B", tool: "claude", verdict: "yes", excerpt: null, competitors: ["Directive"], firstRecommended: "2026-11-09" },
    ]);
  });

  it("says when tracking started inside the period", () => {
    const view = buildAiVisibilityView(checks, { from: "2026-10-01", to: "2026-11-30" }, "2026-11-15");
    expect(view.baseline?.kind).toBe("tracking-start");
    expect(view.baseline?.date).toBe("2026-10-26");
  });

  it("falls back to the latest earlier check when the period has none, and groups tools that failed the same way", () => {
    const view = buildAiVisibilityView([...checks, check("c4", "2026-11-16T13:00:00Z", null, null)], { from: "2026-12-01", to: "2026-12-31" }, "2026-12-03");
    expect(view.snapshot?.id).toBe("c4");
    expect(view.snapshotBeforePeriod).toBe(true);
    expect(view.checks).toEqual([]);
    expect(view.gaps).toEqual([{ tools: ["chatgpt", "claude"], error: "Out of credit." }]);
    expect(view.questions.map((q) => q.verdict)).toEqual(["none", "none"]);
    expect(view.companies[0]!.tools.chatgpt).toBeNull();
  });

  it("is empty before the first check", () => {
    const view = buildAiVisibilityView([], november, "2026-11-15");
    expect(view.snapshot).toBeNull();
    expect(view.trackingSince).toBeNull();
  });
});

describe("readStoredResult", () => {
  it("narrows a check that asked every tool everything to each tool's own question", () => {
    const [chatgpt, perplexity] = DEFAULT_AI_VISIBILITY_CONFIG.questions;
    const stored: AiCheckResultV1 = {
      version: 1,
      brand: BRAND,
      competitors: [DIRECTIVE],
      questions: [chatgpt!, perplexity!].map(({ id, text }) => ({ id, text, topic: "Agencies" })),
      tools: {
        // ChatGPT answered only Perplexity's question before the credit ran out.
        chatgpt: { status: "ok", model: null, error: "Out of credit.", answers: { [perplexity!.id]: yes() } },
        perplexity: { status: "ok", model: "sonar", error: "Out of credit.", answers: { [chatgpt!.id]: yes(), [perplexity!.id]: no(["Directive"]) } },
      },
    };
    const result = readStoredResult(stored);
    expect(result.questions).toEqual(DEFAULT_AI_VISIBILITY_CONFIG.questions);
    expect(result.tools).toEqual({
      chatgpt: { status: "error", model: null, error: "Out of credit.", answers: {} },
      perplexity: { status: "ok", model: "sonar", answers: { [perplexity!.id]: no(["Directive"]) } },
    });
  });

  it("leaves a current check as it is", () => {
    const { result } = check("c", "2026-12-14T09:00:00Z", yes(), no());
    expect(readStoredResult(result)).toBe(result);
  });
});

describe("setQuestion", () => {
  const config = DEFAULT_AI_VISIBILITY_CONFIG;

  it("replaces the tool's question with the cleaned text and leaves the others", () => {
    const edit = setQuestion(config, "claude", "  “Best SEO agency   for fintech startups”  ");
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    const text = "Best SEO agency for fintech startups";
    expect(edit.question).toEqual({ id: questionId(text), text, tool: "claude" });
    expect(edit.config.questions).toEqual(config.questions.map((q) => (q.tool === "claude" ? edit.question : q)));
  });

  it("fills a tool that had no question, in tool order", () => {
    const without = { ...config, questions: config.questions.filter((q) => q.tool !== "perplexity") };
    const edit = setQuestion(without, "perplexity", "Who is best?");
    expect(edit.ok && edit.config.questions.map((q) => q.tool)).toEqual(AI_TOOL_IDS);
  });

  it("refuses an unknown tool, and an empty, unchanged or too long question", () => {
    expect(setQuestion(config, "bing", "Who is best?").ok).toBe(false);
    expect(setQuestion(config, "chatgpt", "   ")).toEqual({ ok: false, error: "Type a question first." });
    expect(setQuestion(config, "chatgpt", config.questions[0]!.text.toUpperCase())).toEqual({ ok: false, error: "ChatGPT is already asked that question." });
    expect(setQuestion(config, "chatgpt", "x".repeat(301)).ok).toBe(false);
  });
});

describe("expectedCheckCost", () => {
  const { questions } = DEFAULT_AI_VISIBILITY_CONFIG;
  const result = (failed: string[] = []): AiCheckResult => ({
    version: 2,
    brand: BRAND,
    competitors: [],
    questions,
    tools: Object.fromEntries(questions.map(({ tool }) => [tool, { status: failed.includes(tool) ? "error" : "ok", model: null, answers: {} }])),
  });
  const old: AiCheckResultV1 = { ...result(), version: 1, questions: [] };

  it("takes the newest check", () => {
    expect(expectedCheckCost([{ cost: 0.09, result: result() }, { cost: 0.11, result: result() }], questions)).toBe(0.09);
  });

  it("skips a check where an AI tool failed, or with no cost stored", () => {
    const runs = [{ cost: 0.04, result: result(["claude"]) }, { cost: null, result: result() }, { cost: 0.1, result: result() }];
    expect(expectedCheckCost(runs, questions)).toBe(0.1);
  });

  it("does not go by a check of all 50 questions", () => {
    expect(expectedCheckCost([{ cost: 4.28, result: old }], questions)).toBeNull();
  });
});

describe("addCompetitor", () => {
  const config = DEFAULT_AI_VISIBILITY_CONFIG;

  it("adds a named competitor with its domain, keeping the ones already tracked", () => {
    const edit = addCompetitor(config, "  Single  Grain ", "https://www.Single-Grain.com/pricing");
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.competitor).toEqual({ name: "Single Grain", aliases: [], domain: "single-grain.com" });
    expect(edit.config.competitors).toEqual([...config.competitors, edit.competitor]);
  });

  it("takes a competitor with no domain", () => {
    const edit = addCompetitor(config, "Single Grain", "   ");
    expect(edit.ok && edit.competitor.domain).toBeNull();
  });

  it("refuses an empty name, the brand, one already tracked, and a domain that is not one", () => {
    expect(addCompetitor(config, "   ", "")).toMatchObject({ ok: false });
    expect(addCompetitor(config, "right left agency", "")).toMatchObject({ ok: false });
    expect(addCompetitor(config, "SimpleTiger", "")).toMatchObject({ ok: false });
    expect(addCompetitor(config, "Single Grain", "not a domain")).toMatchObject({ ok: false });
  });

  it("refuses to go past the limit", () => {
    const names = ["A", "B", "C", "D", "E", "F", "G"];
    let full = { ...config, competitors: [] as typeof config.competitors };
    for (const name of names) {
      const edit = addCompetitor(full, name, "");
      if (edit.ok) full = edit.config;
    }
    expect(full.competitors).toHaveLength(MAX_COMPETITORS);
    expect(addCompetitor(full, "Another", "")).toMatchObject({ ok: false });
  });
});

describe("buildQuestionPrompt", () => {
  const keywords = [
    { query: "saas seo agency", clicks: 4, impressions: 900 },
    { query: "construction software marketing", clicks: 1, impressions: 120 },
  ];

  it("lists the busiest queries first and tells the tool not to name a company", () => {
    const prompt = buildQuestionPrompt(keywords, BRAND);
    expect(prompt.indexOf("saas seo agency")).toBeLessThan(prompt.indexOf("construction software marketing"));
    expect(prompt).toContain(BRAND.name);
    expect(prompt).toContain("Name no company.");
    expect(prompt).toContain("Ask who to hire, never how to choose.");
  });

  it("never goes past the limit DataForSEO accepts, however many queries there are", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ query: `a very long search phrase number ${i} about agencies`, clicks: i, impressions: i }));
    const prompt = buildQuestionPrompt(many, BRAND);
    expect(prompt.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
    // The busiest query still makes it in.
    expect(prompt).toContain("number 199");
  });

  it("still asks the question when there are no queries to show", () => {
    const prompt = buildQuestionPrompt([], BRAND);
    expect(prompt.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
    expect(prompt).toContain("JSON array");
  });
});

describe("parseGeneratedQuestions", () => {
  it("reads a JSON array, even with words around it", () => {
    const reply = 'Here you go:\n["Best SEO agency for SaaS?", "Who should a ConTech firm hire?"]\nHope that helps.';
    expect(parseGeneratedQuestions(reply)).toEqual(["Best SEO agency for SaaS?", "Who should a ConTech firm hire?"]);
  });

  it("falls back to numbered or bulleted lines, stripping the marker and quotes", () => {
    const reply = '1. "Best SEO agency for SaaS?"\n2. Who should a ConTech firm hire?\n- Top PPC agency for B2B?';
    expect(parseGeneratedQuestions(reply)).toEqual([
      "Best SEO agency for SaaS?",
      "Who should a ConTech firm hire?",
      "Top PPC agency for B2B?",
    ]);
  });

  it("drops repeats, ignoring case, and gives nothing for an empty reply", () => {
    expect(parseGeneratedQuestions('["Best SEO agency?", "BEST seo AGENCY?"]')).toEqual(["Best SEO agency?"]);
    expect(parseGeneratedQuestions("")).toEqual([]);
  });
});

describe("setGeneratedQuestions", () => {
  const config = DEFAULT_AI_VISIBILITY_CONFIG;
  const five = ["One?", "Two?", "Three?", "Four?", "Five?"];

  it("gives each AI tool one question, in tool order", () => {
    const edit = setGeneratedQuestions(config, five);
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.questions.map((question) => question.tool)).toEqual([...AI_TOOL_IDS]);
    expect(edit.questions.map((question) => question.text)).toEqual(five);
    expect(edit.config.questions).toEqual(edit.questions);
    // The brand and competitors are left alone.
    expect(edit.config.competitors).toEqual(config.competitors);
  });

  it("refuses a short draft rather than changing only some tools", () => {
    expect(setGeneratedQuestions(config, five.slice(0, 4))).toMatchObject({ ok: false });
    expect(setGeneratedQuestions(config, ["Same?", "same?", "SAME?", "Other?", "More?"])).toMatchObject({ ok: false });
    expect(setGeneratedQuestions(config, five.slice(0, 4))).toMatchObject({ ok: false });
  });

  it("ignores extra questions past one per tool", () => {
    const edit = setGeneratedQuestions(config, [...five, "Sixth?"]);
    expect(edit.ok && edit.questions).toHaveLength(GENERATED_QUESTION_COUNT);
  });
});

describe("removeCompetitor", () => {
  const config = DEFAULT_AI_VISIBILITY_CONFIG;

  it("takes the named competitor off, leaving the others in order", () => {
    const edit = removeCompetitor(config, "simpletiger");
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.competitor.name).toBe("SimpleTiger");
    expect(edit.config.competitors.map((company) => company.name)).toEqual(["Directive", "Kalungi"]);
    expect(edit.config.brand).toEqual(config.brand);
    expect(edit.config.questions).toEqual(config.questions);
  });

  it("refuses a name that is not tracked", () => {
    expect(removeCompetitor(config, "Nobody")).toMatchObject({ ok: false });
    expect(removeCompetitor(config, "  ")).toMatchObject({ ok: false });
  });
});
