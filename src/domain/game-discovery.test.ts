import { expect, it, vi } from "vitest";
import { discoveryResults, type DiscoveryLocation } from "./game-discovery";

it.each([undefined, "", " \t\n "])("skips reading search text for a blank query (%j)", q => {
  const title = vi.fn(() => "Quest");
  const rows = Array.from({ length: 23 }, (_, index) => ({
    get title() { return title(); },
    context: "",
    href: `/quests/${index}`,
    section: index === 0 ? "Special" : "Story",
    scope: index === 1 ? "exploration" : "completion",
  } as const));
  const result = discoveryResults(rows, { q, section: "Story", scope: "completion", page: "99" });
  expect(title).not.toHaveBeenCalled();
  expect(result).toEqual({ rows: [rows[22]], total: 21, pages: 2, page: 2 });
});

it("preserves punctuation and normalized multi-term searches across title and context", () => {
  const rows: DiscoveryLocation[] = [
    { title: "Café", context: "ISO-8", section: "Story", href: "/a" },
    { title: "Café", context: "Gold", section: "Story", href: "/b" },
    { title: "Tower", context: "ISO-8", section: "Class Tower", href: "/c" },
  ];
  expect(discoveryResults(rows, { q: "  ISO8   CAFE  " }).rows).toEqual([rows[0]]);
  expect(discoveryResults(rows, { q: " !- " }).rows).toEqual(rows);
  expect(discoveryResults(rows, { scope: "completion" }).total).toBe(0);
});
