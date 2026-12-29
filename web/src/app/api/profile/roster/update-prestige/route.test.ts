import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const mock = vi.hoisted(() => ({ profile: vi.fn(), load: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mock.profile }));
vi.mock("@/lib/roster-recommendation-service", () => ({ loadPlayerRosterPrestigeInsightSnapshot: mock.load }));
vi.mock("@cerebro/core/services/playerPrestigeService", () => ({ recordChampionPrestige: mock.write }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (fn: unknown) => fn }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  mock.profile.mockResolvedValue({ id: "viewer", championPrestige: 32000 });
});
const sync = (body: object) => POST(new Request("https://example.com/api/profile/roster/update-prestige", {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
}));

it("refuses another profile or an unbound legacy request before reading the roster", async () => {
  for (const body of [{ playerId: "other" }, { championPrestige: 38000 }]) {
    expect((await sync(body)).status).toBe(409);
  }
  expect(mock.load).not.toHaveBeenCalled();
  expect(mock.write).not.toHaveBeenCalled();
});

it("uses the current profile's calculated score even if the request supplies another score", async () => {
  mock.load.mockResolvedValue({ insights: { top30Average: 32482 } });
  expect((await sync({ playerId: "viewer", championPrestige: 99999 })).status).toBe(200);
  expect(mock.load).toHaveBeenCalledWith("viewer", {});
  expect(mock.write).toHaveBeenCalledWith({}, "viewer", 32482);
});

it.each([0, 32001])("does not overwrite a stored score for an empty or unchanged roster (%i)", async top30Average => {
  mock.load.mockResolvedValue({ insights: { top30Average } });
  expect((await sync({ playerId: "viewer" })).status).toBe(200);
  expect(mock.write).not.toHaveBeenCalled();
});
