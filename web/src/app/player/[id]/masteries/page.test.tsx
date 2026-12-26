// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MemberMasteriesPage from "./page";

const { viewer, findFirst } = vi.hoisted(() => ({ viewer: vi.fn(), findFirst: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: viewer }));
vi.mock("@/lib/prisma", () => ({ prisma: { player: { findFirst } } }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not found"); },
  redirect: (url: string) => { throw new Error("redirect " + url); },
}));

const page = (id = "member") => MemberMasteriesPage({ params: Promise.resolve({ id }) });
const user = { id: "viewer", allianceId: "team", isOfficer: false };
const setup = {
  slot: 1, name: "Quests", isDefense: false, ranks: { strength: 1 },
  updatedAt: new Date("2026-12-19"), id: "internal-id", revision: 3, catalogVersion: "v1",
};

beforeEach(() => {
  vi.resetAllMocks();
  viewer.mockResolvedValue(user);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => vi.unstubAllGlobals());

it.each([null, { ...user, allianceId: null }])("requires an active profile with an alliance for other players", async profile => {
  viewer.mockResolvedValue(profile);
  await expect(page()).rejects.toThrow("not found");
  expect(findFirst).not.toHaveBeenCalled();
});

it("routes the owner to the editor even without an alliance", async () => {
  viewer.mockResolvedValue({ ...user, allianceId: null });
  await expect(page(user.id)).rejects.toThrow("redirect /profile/masteries");
  expect(findFirst).not.toHaveBeenCalled();
});

it.each([false, true])("scopes direct links to both current memberships even for elevated roles (%s)", async elevated => {
  viewer.mockResolvedValue({ ...user, isOfficer: elevated, isBotAdmin: elevated });
  findFirst.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("not found");
  expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "member", allianceId: "team", alliance: { members: { some: { id: "viewer" } } } },
  }));
});

it("lets ordinary members inspect saved setups, preferring defense, with no edit actions", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const member = { ingameName: "Sam", masteryPresets: [] };
  try {
    findFirst.mockResolvedValue(member);
    await act(async () => root.render(await page()));
    expect(host.textContent).toContain("hasn’t saved");
    expect(host.querySelector("button")).toBeNull();

    findFirst.mockResolvedValue({ ...member, masteryPresets: [
      setup, { ...setup, slot: 3, name: "War", isDefense: true, ranks: { strength: 5, "greater-strength": 1 } },
    ] });
    await act(async () => root.render(await page()));
    expect(host.textContent).toContain("Sam’s masteries");
    expect(host.textContent).toContain("AW defense");
    expect(host.textContent).toContain("6 points");
    expect(host.querySelector("select, input:not([type=search]), [role=switch]")).toBeNull();
    const node = host.querySelector<HTMLButtonElement>('button[aria-label="Strength · 5/9"]')!;
    await act(async () => {
      node.click();
      node.click();
      for (const key of ["+", "-", "0"]) node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    expect(host.textContent).toContain("Current · Rank 5");
    expect(host.textContent).not.toContain("Tap again");
    const slots = host.querySelectorAll<HTMLButtonElement>('[aria-label="Saved setups"] button');
    expect(slots[1].getAttribute("aria-pressed")).toBe("true");
    await act(async () => slots[0].click());
    expect(host.textContent).toContain("Current · Rank 1");
    expect(host.textContent).toContain("1 point · Saved");
    expect(host.textContent).not.toContain("AW defense");
  } finally {
    await act(async () => root.unmount());
  }
});
