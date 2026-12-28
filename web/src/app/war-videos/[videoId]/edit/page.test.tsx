import { beforeEach, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import EditWarVideoPage from "./page";

const db = vi.hoisted(() => ({
  warVideo: { findUnique: vi.fn() },
  warFight: { findMany: vi.fn() },
  champion: { findMany: vi.fn() },
  player: { findMany: vi.fn() },
  warNode: { findMany: vi.fn() },
}));
const auth = vi.hoisted(() => ({ profiles: vi.fn(), admin: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => ({ getUserProfiles: auth.profiles }));
vi.mock("@/lib/admin-war-video-auth", () => ({ canManageWarVideos: auth.admin }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not found"); },
  redirect: (url: string) => { throw new Error(url); },
}));
vi.mock("../../upload/WarVideoForm", () => ({ WarVideoForm: () => null }));

const owner = { id: "p", ingameName: "Owner", battlegroup: 1, allianceId: "a", alliance: { canUploadFiles: true } };
const other = { ...owner, id: "q", ingameName: "Other" };
const video = {
  id: "v", url: "https://youtu.be/example", description: "Notes", visibility: "alliance",
  submittedById: owner.id, submittedBy: owner,
};
const fight = {
  id: "f", nodeId: 7, attackerId: 1, defenderId: 2, battlegroup: 2, death: 1,
  attemptCount: 2, attemptNumber: 1, attemptRevision: 3, contribution: 60,
  player: { id: other.id, ingameName: other.ingameName },
  war: { season: 69, warNumber: null, warTier: 1, mapType: "BIG_THING" },
};
const open = async () => (await EditWarVideoPage({ params: Promise.resolve({ videoId: "v" }) })).props.children.props;

beforeEach(() => {
  vi.resetAllMocks();
  clearCache("all-champions-", true);
  auth.admin.mockResolvedValue(false);
  auth.profiles.mockResolvedValue([{ id: "other-profile" }, { id: owner.id }]);
  db.warVideo.findUnique.mockResolvedValue(video);
  db.warFight.findMany.mockResolvedValue([]);
  db.champion.findMany.mockResolvedValue([]);
  db.player.findMany.mockResolvedValue([other, owner]);
  db.warNode.findMany.mockResolvedValue([{ id: 7, nodeNumber: 12 }]);
});

it("returns 404 or redirects non-owners before loading any editor data", async () => {
  db.warVideo.findUnique.mockResolvedValueOnce(null);
  await expect(open()).rejects.toThrow("not found");
  expect(auth.profiles).not.toHaveBeenCalled();
  auth.profiles.mockResolvedValue([other]);
  await expect(open()).rejects.toThrow("/war-videos/v");
  for (const model of [db.warFight, db.champion, db.player, db.warNode]) {
    expect(model.findMany).not.toHaveBeenCalled();
  }
});

it("keeps playable choices, linked and legacy fights, chapter times and prefight IDs", async () => {
  const abilities = [{ ability: { name: "Pre-Fight Ability" } }];
  const odin = { id: 3, name: "Odin", class: "COSMIC", abilities, images: { p_32: "/tiny" } };
  db.champion.findMany.mockResolvedValue([odin]);
  db.warFight.findMany.mockResolvedValue([
    { ...fight, recordings: [{ startSeconds: 0 }], prefightChampions: [{ championId: 3 }, { championId: 4 }] },
    { ...fight, id: "second", recordings: [{ startSeconds: 101 }], prefightChampions: [] },
    { ...fight, id: "legacy", player: null, recordings: [], prefightChampions: [] },
  ]);
  const props = await open();
  expect(db.champion.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { isPlayable: true }, orderBy: { name: "asc" },
  }));
  expect(db.warFight.findMany).toHaveBeenCalledWith({
    where: { OR: [{ video: { is: { id: "v" } } }, { recordings: { some: { video: { is: { id: "v" } } } } }] },
    orderBy: { createdAt: "asc" },
    select: expect.objectContaining({
      recordings: { where: { videoId: "v" }, select: { startSeconds: true } },
      prefightChampions: { select: { championId: true } },
    }),
  });
  const { select } = db.warFight.findMany.mock.calls[0][0];
  for (const key of ["attacker", "defender", "node"]) expect(select).not.toHaveProperty(key);
  expect(props).toMatchObject({
    mode: "edit", editVideoId: "v", initialUserId: "p", canUploadFilesOverride: true,
    initialVideo: { url: video.url, description: "Notes", visibility: "alliance" },
    initialChampions: [{ ...odin, images: { p_64: "/tiny", p_128: "/tiny" } }],
    initialPlayers: [other, owner], initialNodes: [{ id: 7, nodeNumber: 12 }],
  });
  expect(props.preFilledFights).toEqual([
    { ...fight, startSeconds: 0, prefightChampions: [{ id: 3 }, { id: 4 }] },
    { ...fight, id: "second", startSeconds: 101, prefightChampions: [] },
    { ...fight, id: "legacy", player: null, startSeconds: null, prefightChampions: [] },
  ]);
});

it("allows admin edits for solo owners and keeps upload permissions and players request-specific", async () => {
  const solo = { ...owner, allianceId: null, alliance: null };
  db.warVideo.findUnique.mockResolvedValueOnce({ ...video, submittedBy: solo });
  auth.profiles.mockResolvedValueOnce([]);
  auth.admin.mockResolvedValueOnce(true);
  expect(await open()).toMatchObject({ initialPlayers: [solo], canUploadFilesOverride: true });
  expect(db.player.findMany).not.toHaveBeenCalled();
  const restricted = { ...owner, alliance: { canUploadFiles: false } };
  db.warVideo.findUnique.mockResolvedValueOnce({ ...video, submittedBy: restricted });
  db.player.findMany.mockResolvedValueOnce([other]);
  expect(await open()).toMatchObject({ initialPlayers: [other, restricted], canUploadFilesOverride: false });
  expect(db.champion.findMany).toHaveBeenCalledTimes(1);
});

it("propagates failed lookups and retries without caching the failure", async () => {
  db.champion.findMany.mockRejectedValueOnce(new Error("offline"));
  await expect(open()).rejects.toThrow("offline");
  expect((await open()).preFilledFights).toEqual([]);
  expect(db.champion.findMany).toHaveBeenCalledTimes(2);
});
