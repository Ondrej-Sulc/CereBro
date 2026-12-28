import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { generateChampionThumbnail } from "./thumbnail";
import { getChampionViewThumbnail } from "./viewThumbnail";

vi.mock("./thumbnail", () => ({
  generateChampionThumbnail: vi.fn(async () => Buffer.from("art")),
}));

const champion = {
  name: "Omega Red",
  class: "MUTANT" as const,
  images: { full_primary: "avatar", full_secondary: "portrait" },
};
const render = vi.mocked(generateChampionThumbnail);

beforeAll(() => { vi.useFakeTimers(); });
beforeEach(() => {
  vi.advanceTimersByTime(60_000);
  vi.clearAllMocks();
});
afterAll(() => { vi.useRealTimers(); });

it("isolates every reply's bytes and expires even frequently accessed artwork", async () => {
  const first = await getChampionViewThumbnail(champion, "tags");
  first.fill(0);
  vi.advanceTimersByTime(59_999);
  const second = await getChampionViewThumbnail(champion, "tags");
  expect(second.toString()).toBe("art");
  second.fill(0);
  expect((await getChampionViewThumbnail(champion, "tags")).toString()).toBe("art");
  expect(render).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1);
  await getChampionViewThumbnail(champion, "tags");
  expect(render).toHaveBeenCalledTimes(2);
});

it("keys the exact render options including both art URLs", async () => {
  await getChampionViewThumbnail(champion, "tags");
  expect(render).toHaveBeenCalledWith({
    championName: "OMEGA RED", championClass: "MUTANT", subcommand: "tags",
    primaryImageUrl: "avatar", secondaryImageUrl: "portrait", width: 800, height: 300,
  });
  await getChampionViewThumbnail(champion, "info");
  await getChampionViewThumbnail({ ...champion, name: "Other" }, "tags");
  await getChampionViewThumbnail({ ...champion, class: "SKILL" }, "tags");
  for (const field of ["full_primary", "full_secondary"]) {
    const images = { ...champion.images, [field]: "changed" };
    await getChampionViewThumbnail({ ...champion, images }, "tags");
  }
  expect(render).toHaveBeenCalledTimes(6);
});

it("retries failed renders and keeps concurrent callers independent", async () => {
  render.mockRejectedValueOnce(new Error("download failed"));
  await expect(getChampionViewThumbnail(champion, "tags")).rejects.toThrow("download failed");
  let cancel!: () => void;
  render.mockImplementationOnce(() => new Promise((_, reject) => {
    cancel = () => reject(new DOMException("cancelled", "AbortError"));
  }));
  const pending = getChampionViewThumbnail(champion, "tags");
  await getChampionViewThumbnail(champion, "tags");
  cancel();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await getChampionViewThumbnail(champion, "tags");
  expect(render).toHaveBeenCalledTimes(3);
});

it("evicts the oldest artwork at the entry limit", async () => {
  for (let id = 0; id < 17; id++) {
    await getChampionViewThumbnail({ ...champion, name: String(id) }, "tags");
  }
  await getChampionViewThumbnail({ ...champion, name: "1" }, "tags");
  expect(render).toHaveBeenCalledTimes(17);
  await getChampionViewThumbnail({ ...champion, name: "0" }, "tags");
  expect(render).toHaveBeenCalledTimes(18);
});

it("evicts by total bytes and skips oversized artwork", async () => {
  const large = Buffer.alloc(5 * 1024 * 1024);
  render.mockResolvedValueOnce(large).mockResolvedValueOnce(large);
  await getChampionViewThumbnail(champion, "tags");
  await getChampionViewThumbnail(champion, "info");
  await getChampionViewThumbnail(champion, "tags");
  expect(render).toHaveBeenCalledTimes(3);
  render.mockResolvedValueOnce(Buffer.alloc(9 * 1024 * 1024));
  await getChampionViewThumbnail(champion, "duel");
  await getChampionViewThumbnail(champion, "duel");
  expect(render).toHaveBeenCalledTimes(5);
});
