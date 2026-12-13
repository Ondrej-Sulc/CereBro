import { beforeEach, expect, it, vi } from "vitest";
import { clearCache, getFromCache } from "./cache";

beforeEach(() => clearCache("test:", true));

it("shares a cold load for the same key and lets other keys proceed", async () => {
  const load = vi.fn(async () => "catalog");
  const results = await Promise.all([
    ...Array.from({ length: 6 }, () => getFromCache("test:one", 60, load)),
    getFromCache("test:two", 60, async () => "other"),
  ]);
  expect(results).toEqual([...Array(6).fill("catalog"), "other"]);
  expect(load).toHaveBeenCalledOnce();
  await getFromCache("test:one", 60, load);
  expect(load).toHaveBeenCalledOnce();
});

it.each([true, false])("does not restore stale data after invalidation (prefix %s)", async prefix => {
  let resolve!: (value: string) => void;
  const pending = new Promise<string>(done => { resolve = done });
  const old = getFromCache("test:catalog", 60, () => pending);
  clearCache(prefix ? "test:" : "test:catalog", prefix);
  expect(await getFromCache("test:catalog", 60, async () => "replacement")).toBe("replacement");
  resolve("old");
  expect(await old).toBe("old");
  expect(await getFromCache("test:catalog", 60, async () => "unexpected")).toBe("replacement");
});

it("keeps partial results private when a caller rejects them for caching", async () => {
  const first = getFromCache("test:partial", 60, async () => "partial", () => false);
  const second = getFromCache("test:partial", 60, async () => "complete", () => true);
  expect(await Promise.all([first, second])).toEqual(["partial", "complete"]);
  expect(await getFromCache("test:partial", 60, async () => "unexpected")).toBe("complete");
});

it("retries after a shared failure and respects opt-out and expiry", async () => {
  const fail = vi.fn(async () => { throw new Error("offline") });
  const results = await Promise.allSettled([getFromCache("test:key", 60, fail), getFromCache("test:key", 60, fail)]);
  expect(results.map(r => r.status)).toEqual(["rejected", "rejected"]);
  expect(fail).toHaveBeenCalledOnce();
  expect(await getFromCache("test:key", 60, async () => null, Boolean)).toBeNull();
  expect(await getFromCache("test:key", 0, async () => "short")).toBe("short");
  expect(await getFromCache("test:key", 60, async () => "fresh")).toBe("fresh");
});
