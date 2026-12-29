// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RelicInventoryProvider, useRelicInventory } from "./relic-inventory";

function Open() {
  const { openEditor } = useRelicInventory();
  return <button id="open" onClick={() => openEditor({ relicId: "test", stars: 5 })}>Edit</button>;
}

it("requires a fresh removal confirmation after switching rarity and back", async () => {
  const entries = [5, 6].map(stars => ({
    id: String(stars), relicId: "test", sourceRarityId: String(stars), slug: "test", name: "Test", shortName: "Test",
    type: "relic", className: "SCIENCE", portraitPath: "/test.png", primaryAttribute: null, secondaryAttribute: null,
    stars, rank: 1, sigLevel: 0, maxRank: 5, maxSignature: 200, current: true, updatedAt: "today", prestige: null,
  }));
  const request = vi.fn(async () => Response.json({ options: entries }));
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.body.appendChild(document.createElement("div"));
  const root = createRoot(el);
  const button = (text: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes(text));
  try {
    await act(async () => root.render(<RelicInventoryProvider initial={{ entries, prestige: null,
      profile: { id: "p", name: "Tester" } }} choices={[]} attributeIcons={{}}><Open /></RelicInventoryProvider>));
    await act(async () => el.querySelector("button")!.click());
    await act(async () => button("Remove from collection")!.click());
    expect(button("Yes, remove relic")).toBeTruthy();
    for (const stars of [6, 5]) {
      await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="${stars} stars"]`)!.click());
      expect(button("Yes, remove relic")).toBeUndefined();
      expect(button("Remove from collection")).toBeTruthy();
    }
    expect(request).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
});
