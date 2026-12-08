import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteSubmission } from "./actions";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { requireSessionUser, deleteLeadCard, findUnique, deleteMany } = vi.hoisted(() => ({
  requireSessionUser: vi.fn<() => Promise<{ name: string; role: string }>>(),
  deleteLeadCard: vi.fn<(id: number) => Promise<void>>(),
  findUnique: vi.fn<() => Promise<{ teamworkTaskId: number | null } | null>>(),
  deleteMany: vi.fn<() => Promise<{ count: number }>>(),
}));
vi.mock("@/server/auth/session", () => ({ requireSessionUser }));
vi.mock("@/server/teamwork/lead-cards", () => ({ deleteLeadCard, moveLeadCard: vi.fn() }));
vi.mock("./lead-card", () => ({ ensureLeadCard: vi.fn(), teamworkReason: (error: Error) => error.message }));
vi.mock("@/server/db/client", () => ({ createDb: () => ({ formSubmission: { findUnique, deleteMany } }), releaseDb: async () => {} }));

describe("deleteSubmission", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fn of [requireSessionUser, deleteLeadCard, findUnique, deleteMany]) fn.mockReset();
    requireSessionUser.mockResolvedValue({ name: "Admin", role: "admin" });
    findUnique.mockResolvedValue({ teamworkTaskId: null });
    deleteMany.mockResolvedValue({ count: 1 });
    deleteLeadCard.mockResolvedValue(undefined);
  });

  it("deletes a submission for an admin", async () => {
    expect(await deleteSubmission("sub-1")).toEqual({ ok: true });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "sub-1" } });
    expect(deleteLeadCard).not.toHaveBeenCalled();
  });

  it("refuses anyone who is not an admin", async () => {
    requireSessionUser.mockResolvedValue({ name: "Member", role: "member" });
    expect(await deleteSubmission("sub-1")).toEqual({ ok: false, error: "Only admins can delete submissions." });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("sends a lead's Teamwork card to the trash first", async () => {
    findUnique.mockResolvedValue({ teamworkTaskId: 42 });
    expect(await deleteSubmission("sub-1")).toEqual({ ok: true });
    expect(deleteLeadCard).toHaveBeenCalledWith(42);
    expect(deleteLeadCard.mock.invocationCallOrder[0]!).toBeLessThan(deleteMany.mock.invocationCallOrder[0]!);
  });

  it("deletes nothing when Teamwork refuses", async () => {
    findUnique.mockResolvedValue({ teamworkTaskId: 42 });
    deleteLeadCard.mockRejectedValue(new Error("Teamwork is down."));
    const result = await deleteSubmission("sub-1");
    expect(result.ok).toBe(false);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("says so when the submission is already gone", async () => {
    findUnique.mockResolvedValue(null);
    expect(await deleteSubmission("sub-1")).toEqual({ ok: false, error: "That submission could not be found." });
    expect(await deleteSubmission("")).toEqual({ ok: false, error: "That submission could not be found." });
  });
});
