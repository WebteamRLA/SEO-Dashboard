import { describe, expect, it } from "vitest";
import { pageFindingTask } from "./task-text";

const about = { url: "https://example.com/about/", detail: "79 characters (aim for 30–60)", context: "About Us | A Long Title" };

describe("pageFindingTask", () => {
  it("describes one page with its current text and the fix", () => {
    const task = pageFindingTask("title-too-long", [about], null);
    expect(task.name).toBe("Title too long: /about/");
    expect(task.description).toContain("Issue: Title too long – 79 characters (aim for 30–60)");
    expect(task.description).toContain("Title now: About Us | A Long Title");
    expect(task.description).toContain("AI Agents › SEO Title & Meta Agent");
  });

  it("lists every page of a group in one task", () => {
    const task = pageFindingTask("missing-h1", [{ ...about, detail: null }, { url: "https://example.com/b/", detail: null, context: null }], "https://dash.example/ai-agents/meta-tags");
    expect(task.name).toMatch(/: 2 pages$/);
    expect(task.description).toContain("- https://example.com/about/\n- https://example.com/b/");
    expect(task.description).toContain("Sent from the SEO Dashboard: https://dash.example/ai-agents/meta-tags");
  });
});
