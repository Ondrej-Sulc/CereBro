import { beforeEach, expect, it, vi } from "vitest";
import { uploadFormData } from "@/lib/api/upload-form";
import { clearCache } from "@/lib/cache";
import { getChampionImageUrl, isChampionImages } from "@/lib/championHelper";
import { GET } from "./route";

const db = vi.hoisted(() => ({
  champion: { findMany: vi.fn() },
  uploadToken: { findUnique: vi.fn(), create: vi.fn() },
  player: { findMany: vi.fn() },
  warNode: { findMany: vi.fn() },
  warTactic: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const user = { id: "p", allianceId: "a" };
const players = [{ ...user, alliance: { canUploadFiles: true } }];
const champion = {
  id: 1, name: "Odin", class: "COSMIC",
  images: { p_64: "/small", p_128: "/large", hero: "/unused" },
  abilities: [{ ability: { name: "Pre-Fight Ability" } }],
};
const query = {
  orderBy: { name: "asc" },
  select: {
    id: true, name: true, class: true, images: true,
    abilities: {
      where: { ability: { name: "Pre-Fight Ability" } },
      select: { ability: { select: { name: true } } },
    },
  },
};
const read = (token = "valid") => GET(new Request(`https://example.test/api/form-data?token=${token}`));

beforeEach(() => {
  vi.resetAllMocks();
  clearCache("all-champions-", true);
  db.uploadToken.findUnique.mockResolvedValue({ player: user, expiresAt: new Date(Date.now() + 60000) });
  db.uploadToken.create.mockResolvedValue({ token: "new" });
  db.champion.findMany.mockResolvedValue([champion]);
  db.player.findMany.mockResolvedValue(players);
  db.warNode.findMany.mockResolvedValue([{ id: 7 }]);
  db.warTactic.findMany.mockResolvedValue([{ id: 8 }]);
});

it("keeps the playable picker separate from unrestricted session choices", async () => {
  const choice = { ...champion, images: { p_64: "/small", p_128: "/large" } };
  expect(await (await read()).json()).toEqual({
    champions: [choice], nodes: [{ id: 7 }], tactics: [{ id: 8 }], players, user,
  });
  expect(db.champion.findMany).toHaveBeenCalledWith({ ...query, where: { isPlayable: true } });
  expect(db.player.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { allianceId: "a" } }));
  expect(db.uploadToken.create).not.toHaveBeenCalled();

  const npc = { ...champion, id: 2, name: "Opponent", images: {}, abilities: [] };
  db.champion.findMany.mockResolvedValue([champion, npc]);
  const start = Date.now();
  expect(await uploadFormData(user)).toEqual({
    champions: [choice, npc], nodes: [{ id: 7 }], players, token: "new",
  });
  expect(db.champion.findMany).toHaveBeenLastCalledWith(query);
  expect(db.player.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
    where: { allianceId: "a" }, select: expect.objectContaining({ alliance: { select: { canUploadFiles: true } } }),
  }));
  const { data } = db.uploadToken.create.mock.calls[0][0];
  expect(data.playerId).toBe(user.id);
  expect(data.expiresAt.getTime()).toBeGreaterThanOrEqual(start + 30 * 60000);
  expect(data.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60000);
});

it("keeps alliance credentials out of picker and token responses", async () => {
  const result = await read();
  expect(result.headers.get("Cache-Control")).toContain("no-store");
  const select = { id: true, allianceId: true, ingameName: true, battlegroup: true, alliance: { select: { canUploadFiles: true } } };
  expect(db.uploadToken.findUnique.mock.calls[0][0].select.player).toEqual({ select });
  expect(db.player.findMany.mock.calls[0][0].select).toEqual(select);
});

it("preserves picker, matchup and filmstrip fallbacks for incomplete artwork", async () => {
  const variants = [{ p_64: " ", full_primary: "/full", p_128: "/large" }, { p_32: "/tiny" }, { hero: "/hero" }, {}, null];
  db.champion.findMany.mockResolvedValue(variants.map((images, id) => ({ ...champion, id, images })));
  const { champions } = await uploadFormData(user);
  for (const { id, images } of champions) {
    expect(isChampionImages(images)).toBe(isChampionImages(variants[id]));
    for (const size of ["64", "128"] as const) {
      expect(getChampionImageUrl(images, size)).toBe(getChampionImageUrl(variants[id], size));
    }
  }
});

it("checks each token before reading choices", async () => {
  expect((await read("")).status).toBe(400);
  db.uploadToken.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ player: user, expiresAt: new Date(0) });
  expect((await read("unknown")).status).toBe(401);
  expect((await read("expired")).status).toBe(401);
  expect(db.champion.findMany).not.toHaveBeenCalled();
});

it("shares a slow playable lookup without sharing player data and retries after a dropped read", async () => {
  const solo = { id: "solo", allianceId: null };
  db.champion.findMany.mockRejectedValueOnce(new Error("connection dropped"));
  expect((await read()).status).toBe(500);
  db.uploadToken.findUnique.mockResolvedValueOnce({ player: solo, expiresAt: new Date(Date.now() + 60000) });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  db.champion.findMany.mockImplementationOnce(async () => { await pending; return [champion]; });
  const first = read("solo");
  const second = read();
  await vi.waitFor(() => expect(db.warNode.findMany).toHaveBeenCalledTimes(3));
  release();
  expect(await (await first).json()).toMatchObject({ players: [solo], user: solo, champions: [{ id: 1 }] });
  expect(await (await second).json()).toMatchObject({ players, user, champions: [{ id: 1 }] });
  expect(db.champion.findMany).toHaveBeenCalledTimes(2);
});
