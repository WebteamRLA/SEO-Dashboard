import { describe, expect, it } from "vitest";
import { normalizeTeamworkSite, parseTeamworkProjects, teamworkPersonName } from "./teamwork-site";

describe("normalizeTeamworkSite", () => {
  it("accepts a Teamwork site however it is typed", () => {
    expect(normalizeTeamworkSite("rightleft.teamwork.com")).toBe("https://rightleft.teamwork.com");
    expect(normalizeTeamworkSite(" https://RightLeft.teamwork.com/app/home ")).toBe("https://rightleft.teamwork.com");
    expect(normalizeTeamworkSite("https://client.eu.teamwork.com")).toBe("https://client.eu.teamwork.com");
  });

  it("refuses anything that is not a teamwork.com site over https", () => {
    expect(normalizeTeamworkSite("")).toBeNull();
    expect(normalizeTeamworkSite("http://rightleft.teamwork.com")).toBeNull();
    expect(normalizeTeamworkSite("https://teamwork.com.evil.example")).toBeNull();
    expect(normalizeTeamworkSite("https://evil.example/rightleft.teamwork.com")).toBeNull();
    expect(normalizeTeamworkSite("https://a.b.teamwork.com")).toBeNull();
    expect(normalizeTeamworkSite("https://user:pass@rightleft.teamwork.com")).toBeNull();
    expect(normalizeTeamworkSite("https://rightleft.teamwork.com:8443")).toBeNull();
  });
});

describe("parseTeamworkProjects", () => {
  it("lists projects across pages by name, once each", () => {
    expect(
      parseTeamworkProjects([
        { projects: [{ id: 761381, name: "Pipeline - Business Development" }, { id: 719913, name: "RLA SEO" }] },
        { projects: [{ id: "719913", name: "RLA SEO" }, { id: "abc", name: "Broken" }, { id: 5, name: " " }] },
        null,
      ]),
    ).toEqual([
      { id: "761381", name: "Pipeline - Business Development" },
      { id: "5", name: "Project 5" },
      { id: "719913", name: "RLA SEO" },
    ]);
  });
});

describe("teamworkPersonName", () => {
  it("reads the v3 and v1 shapes", () => {
    expect(teamworkPersonName({ person: { firstName: "Web", lastName: "Team" } })).toBe("Web Team");
    expect(teamworkPersonName({ person: { "first-name": "Courtney", "last-name": "" } })).toBe("Courtney");
    expect(teamworkPersonName({})).toBeNull();
  });
});
