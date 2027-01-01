// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HomeEffects } from "./HomeEffects";

let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<HomeEffects />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const browse = () => [...document.querySelectorAll("button")].find(button => /Browse all .*guides/.test(button.textContent ?? ""));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

async function search(value: string) {
  const input = dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("lets players find counter and ability guides for the same effect from Home", async () => {
  expect(browse()).toBeDefined();
  expect(dialog()).toBeNull();
  await act(async () => browse()!.click());
  const links = () => [...dialog()!.querySelectorAll<HTMLAnchorElement>("a")];
  expect(browse()?.textContent).toContain(String(links().length));
  expect(links().some(link => link.pathname === "/glossary/guides/abilities-armor-up")).toBe(true);
  await search("  sHoCk ");
  expect(links().map(link => link.pathname)).toEqual(expect.arrayContaining([
    "/glossary/guides/shock", "/glossary/guides/abilities-shock",
  ]));
  expect(links().every(link => /shock/i.test(link.textContent!))).toBe(true);
  expect(links().find(link => link.pathname.endsWith("/shock"))?.textContent).toMatch(/Counter/);
  expect(links().find(link => link.pathname.endsWith("/abilities-shock"))?.textContent).toMatch(/Inflict/);
});

it("filters by guide type, ranks the exact effect first and recovers from an empty search", async () => {
  await act(async () => browse()!.click());
  const pick = async (label: string) => {
    const button = [...dialog()!.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  };
  await search("Shock");
  await pick("Inflicts");
  const results = () => [...dialog()!.querySelectorAll<HTMLAnchorElement>("a")].map(link => link.pathname);
  expect(results()[0]).toBe("/glossary/guides/abilities-shock");
  expect(results()).not.toContain("/glossary/guides/shock");
  await pick("Counters");
  expect(results()[0]).toBe("/glossary/guides/shock");
  await search("Not a real effect");
  expect(results()).toHaveLength(0);
  expect(dialog()?.textContent).toContain("No matching guides");
  await pick("Clear filters");
  expect(results()).toContain("/glossary/guides/abilities-shock");
  await pick("Gains");
  expect(results()).toContain("/glossary/guides/abilities-regeneration");
  expect(results()).not.toContain("/glossary/guides/abilities-shock");
});

it("focuses search on desktop and clears the previous query when the picker is reopened", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const trigger = browse()!;
  await act(async () => trigger.click());
  const input = () => dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(document.activeElement === input()).toBe(true);
  await search("Armor");
  await act(async () => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  expect(dialog()).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  await act(async () => trigger.click());
  expect(input().value).toBe("");
});
