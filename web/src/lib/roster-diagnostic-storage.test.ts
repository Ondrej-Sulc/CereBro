import { expect, it, vi } from "vitest";
import { startDiagnosticCleanup } from "./roster-diagnostic-storage";

const { revoke, remove } = vi.hoisted(() => ({ revoke: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { rosterDiagnostic: {
  updateMany: revoke, deleteMany: remove, findMany: async () => [],
} } }));

it("sweeps expired images at startup and retries on a single timer without waiting for traffic", async () => {
  vi.useFakeTimers();
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    revoke.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ count: 1 });
    startDiagnosticCleanup();
    startDiagnosticCleanup();
    expect(revoke).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(report).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledWith({ where: {
      state: "DELETED", OR: [{ expiresAt: { lte: new Date() } }, { ownerId: null }, { uploadId: null }],
    } });
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    report.mockRestore();
  }
});
