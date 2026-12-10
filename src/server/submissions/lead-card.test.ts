import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureLeadCard } from "./lead-card";

vi.mock("server-only", () => ({}));
const { findSubmission, createLeadCard, deleteLeadCard, moveLeadCard, updateMany } = vi.hoisted(() => ({
  findSubmission: vi.fn(),
  createLeadCard: vi.fn<() => Promise<number>>(),
  deleteLeadCard: vi.fn<() => Promise<void>>(),
  moveLeadCard: vi.fn<() => Promise<void>>(),
  updateMany: vi.fn<() => Promise<{ count: number }>>(),
}));
vi.mock("@/lib/data/submissions", () => ({ findSubmission }));
vi.mock("@/lib/domain/submission-lead", () => ({ submissionToLead: (submission: unknown) => submission }));
vi.mock("@/server/teamwork/lead-cards", () => ({ createLeadCard, deleteLeadCard, moveLeadCard }));
vi.mock("@/server/db/client", () => ({ createDb: () => ({ formSubmission: { updateMany } }), releaseDb: async () => {} }));

const LEAD = { id: "sub-1", isLead: true, teamworkTaskId: null, leadColumn: "first-contact" };

describe("ensureLeadCard", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fn of [findSubmission, createLeadCard, deleteLeadCard, moveLeadCard, updateMany]) fn.mockReset();
    findSubmission.mockResolvedValue(LEAD);
    createLeadCard.mockResolvedValue(501);
    moveLeadCard.mockResolvedValue(undefined);
    deleteLeadCard.mockResolvedValue(undefined);
    updateMany.mockResolvedValue({ count: 1 });
  });

  it("makes the card and links it only if no card was linked meanwhile", async () => {
    expect(await ensureLeadCard("sub-1")).toBeUndefined();
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "sub-1", teamworkTaskId: null } }));
    expect(deleteLeadCard).not.toHaveBeenCalled();
  });

  it("places the new card in the lead's column", async () => {
    await ensureLeadCard("sub-1");
    expect(moveLeadCard).toHaveBeenCalledWith(501, "first-contact");
  });

  it("leaves the card of a lead in Backlog where Teamwork makes it", async () => {
    findSubmission.mockResolvedValue({ ...LEAD, leadColumn: "backlog" });
    await ensureLeadCard("sub-1");
    expect(moveLeadCard).not.toHaveBeenCalled();
  });

  it("still links the card when Teamwork does not move it, and says so", async () => {
    moveLeadCard.mockRejectedValue(new Error("Teamwork did not respond in time."));
    expect(await ensureLeadCard("sub-1")).toMatch(/in Backlog instead of First Contact/);
    expect(updateMany).toHaveBeenCalledOnce();
    expect(deleteLeadCard).not.toHaveBeenCalled();
  });

  it("deletes its own card when another one was linked at the same moment", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    expect(await ensureLeadCard("sub-1")).toBeUndefined();
    expect(deleteLeadCard).toHaveBeenCalledWith(501);
  });

  it("moves an existing card instead of making another", async () => {
    findSubmission.mockResolvedValue({ ...LEAD, teamworkTaskId: 77, leadColumn: "first-contact" });
    await ensureLeadCard("sub-1");
    expect(createLeadCard).not.toHaveBeenCalled();
    expect(moveLeadCard).toHaveBeenCalledWith(77, "first-contact");
  });

  it("does nothing for a submission that is not a lead", async () => {
    findSubmission.mockResolvedValue({ ...LEAD, isLead: false });
    await ensureLeadCard("sub-1");
    expect(createLeadCard).not.toHaveBeenCalled();
  });

  it("turns a database failure into a warning instead of throwing", async () => {
    findSubmission.mockRejectedValue(new Error("db down"));
    expect(await ensureLeadCard("sub-1")).toMatch(/Teamwork card could not be made/);
  });
});
