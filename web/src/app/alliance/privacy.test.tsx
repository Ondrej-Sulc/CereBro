import { beforeEach, expect, it, vi } from "vitest";
import AlliancePage from "./page";
import Onboarding from "./onboarding/page";

const m = vi.hoisted(() => ({
  auth: vi.fn(), members: vi.fn(), alliance: vi.fn(), requests: vi.fn(),
  supporters: vi.fn(async (_players: unknown) => new Set(["me"])),
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: m.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  player: { findMany: m.members }, alliance: { findUnique: m.alliance },
  allianceMembershipRequest: { findMany: m.requests },
} }));
vi.mock("@/lib/support-status", () => ({
  listSupporterPlayerIds: m.supporters, getAllianceScreenshotUnlockStatus: async () => ({ unlocked: true }),
}));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn() } }));
vi.mock("./client-page", () => ({ AllianceManagementClient: () => null }));
vi.mock("./onboarding/client-page", () => ({ AllianceOnboardingClient: () => null }));

const viewer = { id: "me", allianceId: "a", isOfficer: false, isBotAdmin: false,
  discordId: "private-discord", botUserId: "private-bot", alliance: { linkCode: "private-code" } };
const render = () => AlliancePage({ searchParams: Promise.resolve({}) });

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue(viewer);
  m.alliance.mockResolvedValue({ id: "a", guildId: "private-guild", linkCode: "private-code" });
  m.members.mockResolvedValue([{ id: "me", discordId: viewer.discordId, botUserId: viewer.botUserId, roster: [{ updatedAt: new Date(12345) }] }]);
  m.requests.mockResolvedValue([]);
});

it("keeps private fields on the server while showing supporter and Discord badges", async () => {
  const { props } = (await render())!;
  expect(m.requests).not.toHaveBeenCalled();
  expect(m.alliance.mock.calls[0][0].select).toMatchObject({ linkCode: false, linkCodeExpires: false });
  expect(m.supporters).toHaveBeenCalledWith([expect.objectContaining({ discordId: viewer.discordId })]);
  expect(props.members[0].rosterLastUpdatedAt).toBeNull();
  expect(props.members[0].isSupporter).toBe(true);
  expect(props.alliance.discordLinked).toBe(true);
  expect(JSON.stringify(props)).not.toContain("private-");
});

it.each(["isOfficer", "isBotAdmin"])("limits %s recruitment data to actionable requests", async role => {
  m.auth.mockResolvedValue({ ...viewer, [role]: true });
  const { props } = (await render())!;
  expect(props.members[0].rosterLastUpdatedAt).toEqual(new Date(12345));
  expect(props.alliance.linkCode).toBe("private-code");
  expect(m.requests.mock.calls[0][0].where).toEqual({ allianceId: "a", type: "REQUEST", status: "PENDING" });
  expect(m.requests.mock.calls[0][0].select.player).toEqual({ select: { avatar: true, ingameName: true } });
});

it("sends only display fields for pending invites and applications", async () => {
  m.auth.mockResolvedValue({ ...viewer, allianceId: null });
  await Onboarding();
  expect(m.requests).toHaveBeenCalledTimes(2);
  for (const [query] of m.requests.mock.calls) {
    expect(query.where).toMatchObject({ playerId: "me", status: "PENDING" });
    expect(query.select.alliance).toEqual({ select: { id: true, name: true } });
  }
});
