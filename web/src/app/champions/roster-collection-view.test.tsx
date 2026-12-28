// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { loadRosterCollection } from "@/lib/data/roster-collection";
import type { RosterView } from "../profile/roster/roster-view";
import { RosterCollectionView } from "./roster-collection-view";
import { decodeRosterCollection, encodeRosterCollection } from "./roster-transport";

const mocks = vi.hoisted(() => ({
  champions: vi.fn(),
  roster: vi.fn(),
  view: vi.fn((props: ComponentProps<typeof RosterView>) => <span>{props.initialRoster[0]?.rank}</span>),
}));
vi.mock("../profile/roster/roster-view", () => ({ RosterView: mocks.view }));
vi.mock("@/lib/data/champions", () => ({ getCachedAllChampions: mocks.champions }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  roster: { findMany: mocks.roster },
  tag: { findMany: async () => [{ id: 2, name: "Hero", category: "Alignment" }] },
  abilityCategory: { findMany: async () => [{ id: 1, name: "Control", description: "" }] },
} }));
afterEach(() => vi.unstubAllGlobals());

async function fixture() {
  const dates = { createdAt: new Date(0), updatedAt: new Date(123456789) };
  const ability = {
    id: 14, name: "Stun", iconUrl: null, categories: [{ name: "Control" }],
    gameGlossaryTerm: { raw: { nested: ["</script> 🦸", "$1", dates.createdAt.toISOString()] } },
  };
  const partner = { champion: { name: "Partner", images: { hero: "hero.webp" }, class: "TECH" } };
  const link = { type: "ABILITY", source: null, effectForm: "DEBUFF", effectDirection: "INFLICT", ability };
  mocks.champions.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({
    ...dates, id: i + 41, name: String(i), releaseDate: i ? new Date(1234) : null,
    gameId: "hulk", tags: [], images: {}, fullAbilities: { hidden: true },
    abilities: i > 1 ? [] : [
      { ...link, id: i * 2, synergyChampions: [partner], resistances: [
        { effect: { name: "Bleed" }, mechanism: "OTHER", percent: null },
      ] },
      { ...link, id: i * 2 + 1, type: "IMMUNITY", source: "SP1", effectForm: "PASSIVE",
        effectDirection: "GAIN", synergyChampions: [], resistances: [] },
    ],
  })));
  mocks.roster.mockResolvedValue([7, 6].map(stars => ({
    ...dates, id: String(stars), championId: 42, stars, rank: 2, isAscended: false, reservedForAttack: true,
  })));
  return loadRosterCollection({ id: "owner", canManageAttackReservations: false });
}

it("round-trips the authorized collection and the catalog without expanding shared references", async () => {
  const personal = await fixture();
  for (const data of [personal, await loadRosterCollection()]) {
    const encoded = encodeRosterCollection(data);
    expect(encoded).toMatchObject({ version: 1, json: expect.any(String) });
    const decoded = decodeRosterCollection(encoded);
    expect(decoded).toStrictEqual(data);
    for (const row of decoded.roster) {
      expect(row.reservedForAttack).toBe(false);
      expect(row.champion).toBe(decoded.allChampions[1]);
    }
    const [first, second] = decoded.allChampions;
    expect(first.abilities[0].ability).toBe(second.abilities[1].ability);
    expect(first.abilities[0].synergyChampions[0]).toBe(second.abilities[0].synergyChampions[0]);
  }
});

it("keeps small collections native and rejects incompatible snapshots", async () => {
  const data = await fixture();
  const small = { ...data, allChampions: data.allChampions.slice(0, 2) };
  expect(encodeRosterCollection(small)).toBe(small);
  expect(decodeRosterCollection(small)).toBe(small);
  expect(() => decodeRosterCollection({ version: 2, json: "" })).toThrow(/older or newer deployment/);
});

it("hydrates the existing view, keeps edits across rerenders and accepts new server rows", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const data = await fixture();
  const props = { collection: encodeRosterCollection(data) } as ComponentProps<typeof RosterCollectionView>;
  const parent = document.createElement("div");
  parent.innerHTML = renderToString(<RosterCollectionView {...props} />);
  expect(parent.textContent).toBe("2");
  const onRecoverableError = vi.fn();
  const last = () => mocks.view.mock.calls.at(-1)![0];
  const root = await act(async () => hydrateRoot(parent, <RosterCollectionView {...props} />, { onRecoverableError }));
  try {
    expect(onRecoverableError).not.toHaveBeenCalled();
    const initial = last();
    expect(initial).toMatchObject({
      initialRoster: data.roster, allChampions: data.allChampions, initialTags: data.tags,
      initialAbilities: data.abilities, initialImmunities: data.immunities, initialAbilityCategories: data.abilityCategories,
    });
    await act(async () => root.render(<RosterCollectionView {...props} initialLimit={10} />));
    expect(last().initialRoster).toBe(initial.initialRoster);
    expect(last().allChampions).toBe(initial.allChampions);
    await act(async () => root.render(<RosterCollectionView {...props} collection={encodeRosterCollection(data)} />));
    expect(last().initialRoster).not.toBe(initial.initialRoster);
    data.roster[0].rank = 3;
    await act(async () => root.render(<RosterCollectionView {...props} collection={encodeRosterCollection(data)} />));
    expect(parent.textContent).toBe("3");
  } finally {
    await act(async () => root.unmount());
  }
});
