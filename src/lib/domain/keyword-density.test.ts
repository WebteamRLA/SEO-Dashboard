import { describe, expect, it } from "vitest";
import { analyzeKeywords, countPhrase, densityOf, tokenize, phraseCoverage } from "./keyword-density";

describe("tokenize", () => {
  it("lower-cases and keeps inner apostrophes and hyphens", () => {
    expect(tokenize("Don’t miss B2B e-commerce SEO! (2026)")).toEqual(["don't", "miss", "b2b", "e-commerce", "seo", "2026"]);
  });
});

describe("analyzeKeywords", () => {
  const text = "SEO agency services. Our SEO agency builds SEO strategy. The SEO agency team writes content for SEO.";

  it("counts words, skipping filler words, with density as a share of all words", () => {
    const result = analyzeKeywords(text);
    expect(result.wordCount).toBe(17);
    expect(result.terms[1][0]).toEqual({ phrase: "seo", count: 5, density: 29.4 });
    expect(result.terms[1].some((term) => term.phrase === "the" || term.phrase === "our")).toBe(false);
  });

  it("counts phrases that appear at least twice, never starting or ending with a filler word", () => {
    const result = analyzeKeywords(text);
    expect(result.terms[2][0]).toEqual({ phrase: "seo agency", count: 3, density: 35.3 });
    expect(result.terms[2].every((term) => term.count >= 2)).toBe(true);
    expect(result.terms[3].map((term) => term.phrase)).not.toContain("the seo agency");
  });

  it("handles empty text", () => {
    expect(analyzeKeywords("")).toEqual({ wordCount: 0, terms: { 1: [], 2: [], 3: [] } });
  });

  it("ignores bare numbers", () => {
    expect(analyzeKeywords("2026 2026 2026 growth").terms[1].map((term) => term.phrase)).toEqual(["growth"]);
  });
});

describe("countPhrase and densityOf", () => {
  it("counts a phrase word for word, ignoring case and punctuation", () => {
    expect(countPhrase("Hire a B2B SEO agency. b2b seo agency, today! B2B SEO", "b2b seo agency")).toBe(2);
    expect(countPhrase("anything", "  ")).toBe(0);
  });

  it("works out density from a count", () => {
    expect(densityOf(2, 3, 100)).toBe(6);
    expect(densityOf(1, 1, 0)).toBe(0);
  });
});

describe("phraseCoverage", () => {
  it("matches words in any order, singular or plural, ignoring filler words", () => {
    expect(phraseCoverage("15 Best Fintech Marketing Agencies in 2026", "fintech marketing agency")).toBe(1);
    expect(phraseCoverage("SaaS SEO Agency for B2B Growth", "seo agency for saas")).toBe(1);
    expect(phraseCoverage("How to Find Buyer-Intent Topics", "find buyer intent")).toBe(1);
  });

  it("gives the share found, and 0 for an empty phrase", () => {
    expect(phraseCoverage("SaaS Growth Accelerator", "saas pricing")).toBe(0.5);
    expect(phraseCoverage("SaaS", "")).toBe(0);
  });
});
