import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import type { WarPlannerChampion } from "@/types/champion";
import WarDetailsPage from "./[warId]/page";
import DefenseDetailsPage from "./defense/[id]/page";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  attack: vi.fn((_props: { champions: WarPlannerChampion[] }) => null),
  defense: vi.fn((_props: { champions: WarPlannerChampion[] }) => null),
}));
vi.mock("@/lib/prisma", () => {
  const plan = { allianceId: "alliance", alliance: {}, season: 64 };
  const empty = { findMany: async () => [] };
  return { prisma: {
    champion: { findMany: mocks.findMany },
    war: { findUnique: async () => plan, ...empty },
    warDefensePlan: { findFirst: async () => plan },
    alliance: { findUnique: async () => null },
    player: empty, seasonBan: empty, warBan: empty, tag: empty,
  } };
});
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: async () => ({ allianceId: "alliance" }) }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn() } }));
vi.mock("@/lib/war-defense-import-access", () => ({ getWarDefenseImportAccess: vi.fn() }));
vi.mock("./actions", () => ({ updateWarFight: vi.fn(), updateWarStatus: vi.fn() }));
vi.mock("./defense-actions", () => ({ updateDefensePlacement: vi.fn() }));
vi.mock("@/components/FormPageBackground", () => ({ default: () => null }));
vi.mock("@/components/war-planning/war-details-client", () => ({ default: mocks.attack }));
vi.mock("@/components/war-planning/defense-details-client", () => ({ default: mocks.defense }));

it("shares only playable planner fields across attack and defense, including tactics and prefights", async () => {
  clearCache("all-champions-", true);
  const images = {
    hero: "hero", full_primary: "primary", full_secondary: "secondary",
    p_32: "p32", p_64: "p64", p_128: "p128", s_32: "s32", s_64: "s64", s_128: "s128",
  };
  const rows = ["Nova", "Odin"].map((name, id) => ({
    id, name, class: "COSMIC", images, tags: [{ id: 8, name: "Tactic" }], _count: { abilities: id * 2 },
  }));
  mocks.findMany.mockResolvedValue(rows);

  const [attack, defense] = await Promise.all([
    WarDetailsPage({ params: Promise.resolve({ warId: "war" }) }),
    DefenseDetailsPage({ params: Promise.resolve({ id: "plan" }) }),
  ]);
  renderToStaticMarkup(attack);
  renderToStaticMarkup(defense);

  expect(mocks.findMany).toHaveBeenCalledExactlyOnceWith({
    where: { isPlayable: true }, orderBy: { name: "asc" },
    select: {
      id: true, name: true, class: true, images: true,
      tags: { select: { id: true, name: true } },
      _count: { select: { abilities: { where: { ability: { name: "Pre-Fight Ability" } } } } },
    },
  });
  const catalog = mocks.attack.mock.calls[0][0].champions;
  expect(mocks.defense.mock.calls[0][0].champions).toBe(catalog);
  expect(catalog).toEqual(rows.map(({ _count, ...champion }) => ({
    ...champion, hasPrefight: champion.name === "Odin",
  })));
  expect(catalog[0].tags[0]).toBe(catalog[1].tags[0]);
});
