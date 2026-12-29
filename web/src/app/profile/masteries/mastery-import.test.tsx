// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MasteryImport, type ImportContext } from "./mastery-import";
import { captureClientEvent } from "@/lib/observability/client";
import type { PersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";

vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn() }));

let root: Root;
let host: HTMLDivElement;
const apply = vi.fn();
const file = new File(["test"], "offense.png", { type: "image/png" });
const scan = () => Response.json({
  tree: "Offense", ranks: { strength: 1, courage: 3, pierce: 2, defense: 5, vitality: 9, recoil: 99 },
});

beforeEach(() => {
  vi.mocked(captureClientEvent).mockReset();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  apply.mockReset().mockReturnValue(true);
  vi.stubGlobal("fetch", vi.fn());
  let preview = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:http://localhost/image" + ++preview);
    static revokeObjectURL = vi.fn();
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(access: PersonalScreenshotAccess = { kind: "subscription" }, playerId = "active", context: Partial<ImportContext> = {}) {
  await act(async () => root.render(<MasteryImport playerId={playerId} access={access} slot={1} presets={[]} apply={apply} {...context} />));
}
function expectPreviewsReleased(count: number) {
  expect(URL.createObjectURL).toHaveBeenCalledTimes(count);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(count);
  for (let i = 1; i <= count; i++) expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:http://localhost/image" + i);
}
async function press(text: string) {
  const button = [...document.querySelectorAll("button")].find(el =>
    el.textContent?.trim().startsWith(text) || el.getAttribute("aria-label") === text);
  if (!button) throw new Error("Missing button " + text);
  await act(async () => button.click());
}
async function upload(...files: File[]) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
async function set(name: string, value: string) {
  const select = document.querySelector<HTMLSelectElement>('[aria-label="Import ' + name + '"]')!;
  select.value = value;
  await act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
}

it("previews the feature for locked players without allowing uploads or changes", async () => {
  await render({ kind: "locked" });
  await press("Import screenshots · Subscription required");
  const preview = document.querySelector('[role="dialog"]')!;
  expect(preview.textContent).toContain("active personal subscription");
  expect(preview.textContent).toContain("Offense example");
  expect(preview.textContent).toContain("edit, save and compare setups for free");
  expect(preview.querySelector('a[href="/support"]')).not.toBeNull();
  expect(preview.querySelector("input")).toBeNull();
  expect(preview.textContent).not.toContain("Apply to draft");
  await press("Keep editing");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
});

it("shows the last included day only to previous supporters without a subscription", async () => {
  await render({ kind: "grace", expiresAt: "2027-03-26T23:00:00.000Z" });
  await press("Import screenshots");
  expect(document.body.textContent).toContain("through March 26, 2027");
  expect(document.querySelector('input[type="file"]')).not.toBeNull();
  await render();
  expect(document.body.textContent).not.toContain("March 26, 2027");
});

it("compares selected ranks with the destination draft, falling back to saved ranks only for untouched setups", async () => {
  await render({ kind: "subscription" }, "active", {
    drafts: {
      1: { name: "Local quest", draft: { ranks: { strength: 0, pierce: 2, courage: 3 } } },
      3: { name: "Empty", draft: { ranks: {} } },
    },
    presets: [1, 2, 3].map(slot => ({
      id: String(slot), slot, name: "Setup " + slot, isDefense: false, revision: 1, updatedAt: "", catalogVersion: "",
      ranks: { strength: 1, pierce: 1, courage: 1, "greater-strength": 0 },
    })),
  });
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    tree: "Offense", ranks: { strength: 1, courage: 0, pierce: 2, "greater-strength": 0 },
  }));
  await upload(file);
  const summary = () => [...document.querySelectorAll('[aria-label="Selected ranks compared with destination"] li')]
    .map(item => item.textContent);
  expect(summary()).toEqual(["↑ 1 up", "↓ 1 down", "= 1 same", "+ 1 new"]);
  const marker = (name: string) => document.querySelector(`button[aria-label^="${name} · "] [data-change]`)?.textContent;
  expect(marker("Strength")).toBe("↑");
  expect(marker("Courage")).toBe("↓");
  expect(marker("Pierce")).toBe("=");
  expect(marker("Greater Strength")).toBe("+");
  expect(marker("Recoil")).toBeUndefined();
  const selected = () => document.querySelector('[aria-label="Selected mastery"]')?.textContent;
  expect(selected()).toContain("0 → 1");
  await set("Strength", "0");
  expect(summary()).toEqual(["↑ 0 up", "↓ 1 down", "= 2 same", "+ 1 new"]);
  await press("Skip");
  expect(marker("Strength")).toBeUndefined();
  expect(summary()).toEqual(["↑ 0 up", "↓ 1 down", "= 1 same", "+ 1 new"]);
  await press("Pierce · 2/3");
  await set("setup", "2");
  expect(selected()).toContain("1 → 2");
  expect(summary()).toEqual(["↑ 1 up", "↓ 1 down", "= 1 same", "+ 0 new"]);
  await set("setup", "3");
  expect(selected()).toContain("Unknown → 2");
  expect(summary()).toEqual(["↑ 0 up", "↓ 0 down", "= 0 same", "+ 3 new"]);
  expect(apply).not.toHaveBeenCalled();
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ courage: 0, pierce: 2, "greater-strength": 0 }, 3, undefined);
});

it("rechecks screenshot totals across trees as ranks are corrected or skipped, including a zero-point tab", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ tree: "Offense", ranks: { strength: 1, courage: 2 }, tabPoints: 4 }))
    .mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 1 }, tabPoints: 0 }));
  await upload(file, file);
  const warning = () => document.querySelector('[role="alert"]')?.textContent;
  expect(warning()).toContain("Offense · 3 reviewed vs 4 on screenshot");
  expect(warning()).toContain("Defense · 1 reviewed vs 0 on screenshot");
  expect(document.querySelector('button[data-tree="Defense"]')?.textContent).toContain("1 / 0 pts");
  await press("Increase Strength");
  expect(document.querySelector('button[data-tree="Offense"]')?.textContent).toContain("4 / 4 pts");
  expect(warning()).not.toContain("Offense");
  await press("Skip");
  expect(warning()).toContain("Offense · 2 reviewed vs 4 on screenshot");
  await set("Strength", "2");
  await press("Defense");
  await set("Vitality", "0");
  expect(warning()).toBeUndefined();
  expect(apply).not.toHaveBeenCalled();
});

it("does not infer a zero tab total from missing or invalid readings", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(scan())
    .mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 1 }, tabPoints: -2 }));
  await upload(file, file);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector('button[data-tree="Offense"]')?.textContent).toContain("6 / ? pts");
  expect(document.querySelector('button[data-tree="Defense"]')?.textContent).toContain("1 / ? pts");
  expect(document.body.textContent).toContain("7 points");
});

it("reviews three scans, keeps the first per tree, and applies explicit edits and skips", async () => {
  await render();
  await press("Import screenshots");
  let finish!: (result: Response) => void;
  vi.mocked(fetch).mockResolvedValueOnce(scan())
    .mockResolvedValueOnce(Response.json({ tree: "Offense", ranks: { strength: 5 } }))
    .mockReturnValueOnce(new Promise(done => { finish = done; }));
  await upload(file, file, file);
  expect(fetch).toHaveBeenCalledTimes(3);
  const steps = document.querySelectorAll('[aria-label="Screenshot progress"] li');
  expect([...steps].map(step => step.textContent)).toEqual(["Offense", "Skipped", "Scanning"]);
  expect(steps[2].getAttribute("aria-current")).toBe("step");
  await act(async () => finish(Response.json({ tree: "Defense", ranks: { vitality: 0 } })));
  const [url, init] = vi.mocked(fetch).mock.calls[0];
  expect(url).toBe("/api/profile/masteries/screenshots");
  expect(init?.method).toBe("POST");
  expect((init?.body as FormData).get("playerId")).toBe("active");
  expect((init?.body as FormData).get("image")).toBe(file);
  expect(document.body.textContent).toContain("Duplicate Offense skipped");
  expect(apply).not.toHaveBeenCalled();
  expect(document.querySelector('a[aria-label="Open Offense screenshot in a new tab"]')?.getAttribute("href")).toBe("blob:http://localhost/image1");
  expect(document.querySelector('button[data-tree="Proficiencies"]')).toBeNull();
  expect(document.querySelector('button[aria-label="Greater Strength · Not read"]')?.hasAttribute("disabled")).toBe(true);
  await press("Courage · 3/3");
  await set("Courage", "1");
  await press("Pierce · 2/3");
  await set("Pierce", "");
  await press("Defense");
  expect(document.querySelector('a[aria-label="Open Defense screenshot in a new tab"]')?.getAttribute("href")).toBe("blob:http://localhost/image3");
  expect(document.querySelector('[aria-label="Import Vitality"]')).not.toBeNull();
  expect(document.querySelector('[aria-label="Import Pierce"]')).toBeNull();
  await press("Offense");
  expect(document.querySelector('button[aria-label="Pierce · Skipped"]')).not.toBeNull();
  expect(document.body.textContent).toContain("2 points");
  expect(document.body.textContent).toContain("3 ranks selected");
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ strength: 1, courage: 1, vitality: 0 }, 1, undefined);
  expect(vi.mocked(captureClientEvent).mock.calls).toEqual([
    ["mastery_scan_finished", { screenshot_count: 3, accepted_tree_count: 2, outcome: "partial" }],
    ["mastery_import_applied", { tree_count: 2 }],
  ]);
  expectPreviewsReleased(3);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("counts a failed batch without sending image data, file names or response text", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "No ranks recognized" }, { status: 422 }));
  await upload(file);
  expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith("mastery_scan_finished", {
    screenshot_count: 1, accepted_tree_count: 0, outcome: "failure",
  });
});

it("reports each pending screenshot, then retains earlier results after a failed scan", async () => {
  await render();
  await press("Import screenshots");
  let first!: (result: Response) => void;
  let second!: (result: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(done => { first = done; }))
    .mockReturnValueOnce(new Promise(done => { second = done; }));
  await upload(file, file);
  const progress = () => document.querySelector('[role="status"]')?.textContent;
  const preview = () => document.querySelector<HTMLElement>('[role="dialog"] [style*="background-image"]')?.style.backgroundImage;
  expect(fetch).toHaveBeenCalledOnce();
  expect(progress()).toContain("Reading screenshot 1 of 2");
  expect(preview()).toContain("blob:http://localhost/image1");
  await act(async () => first(scan()));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(progress()).toContain("Reading screenshot 2 of 2");
  expect(preview()).toContain("blob:http://localhost/image2");
  expect(document.body.textContent).toContain("Offense");
  expect(document.body.textContent).not.toContain("Apply to draft");
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  await act(async () => second(Response.json({ error: "Unreadable" }, { status: 422 })));
  expect(document.body.textContent).not.toContain("Reading screenshot");
  expect(document.body.textContent).toContain("Unreadable");
  expect(document.body.textContent).toContain("3 ranks selected");
  await press("Start over");
  expect(apply).not.toHaveBeenCalled();
  expectPreviewsReleased(2);
  expect(document.querySelector('input[type="file"]')).not.toBeNull();
});

it("cancels the second scan, releases the first preview and ignores late results", async () => {
  await render();
  await press("Import screenshots");
  let finish!: (result: Response) => void;
  vi.mocked(fetch).mockResolvedValueOnce(scan()).mockReturnValueOnce(new Promise(done => { finish = done; }));
  await upload(file, file);
  expect(URL.createObjectURL).toHaveBeenCalledWith(file);
  await press("Cancel scan");
  expect(vi.mocked(fetch).mock.calls[1][1]?.signal?.aborted).toBe(true);
  expectPreviewsReleased(2);
  await press("Import screenshots");
  await act(async () => finish(Response.json({ tree: "Defense", ranks: { vitality: 2 } })));
  expect(document.querySelector('input[type="file"]')).not.toBeNull();
  expect(document.body.textContent).not.toContain("Apply to draft");
  expect(apply).not.toHaveBeenCalled();
});

it("rejects oversized or invalid files and more than three screenshots before uploading", async () => {
  await render();
  await press("Import screenshots");
  await upload(file, file, file, file);
  expect(document.body.textContent).toContain("one per tree");
  const huge = new File(["test"], "large.jpeg", { type: "image/jpeg" });
  Object.defineProperty(huge, "size", { value: 8 * 1024 * 1024 + 1 });
  await upload(huge, new File(["test"], "test.txt", { type: "text/plain" }));
  expect(document.querySelectorAll('[role="alert"] li')).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["close", "switch", "loss of access"])("aborts pending scans on %s and ignores late replies", async mode => {
  await render();
  await press("Import screenshots");
  let resolve!: (value: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await upload(file, file);
  if (mode === "close") await press("Cancel scan");
  else if (mode === "loss of access") await render({ kind: "locked" });
  else await render({ kind: "subscription" }, "second");
  expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
  expectPreviewsReleased(1);
  await press(mode === "loss of access" ? "Import screenshots · Subscription required" : "Import screenshots");
  await act(async () => resolve(scan()));
  expect(fetch).toHaveBeenCalledOnce();
  if (mode === "loss of access") expect(document.querySelector('input[type="file"]')).toBeNull();
  expect(document.body.textContent).not.toContain("3 ranks selected");
  expect(apply).not.toHaveBeenCalled();
});

it("drops earlier results when server authorization changes", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(scan()).mockResolvedValueOnce(Response.json({ error: "Profile changed" }, { status: 409 }));
  await upload(file, file, file);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain("Profile changed");
  expect(document.body.textContent).not.toContain("3 ranks selected");
  expectPreviewsReleased(2);
});

it.each([true, false])("reviews detected setup and AW defense (%s) before applying", async isDefense => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 1 }, slot: 2, isDefense }))
    .mockResolvedValueOnce(scan());
  await upload(file, file);
  expect(document.body.textContent).toContain("Setup 2 (detected)");
  expect(document.body.textContent).toContain(isDefense ? "On (detected)" : "Off (detected)");
  expect(apply).not.toHaveBeenCalled();
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ vitality: 1, strength: 1, courage: 3, pierce: 2 }, 2, isDefense);
  expect(captureClientEvent).toHaveBeenNthCalledWith(1, "mastery_scan_finished", {
    screenshot_count: 2, accepted_tree_count: 2, outcome: "success",
  });
});

it("skips a different setup and lets the user copy to another slot without moving defense", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 1 }, slot: 2, isDefense: true }))
    .mockResolvedValueOnce(Response.json({ tree: "Offense", ranks: { strength: 2 }, slot: 3, isDefense: false }));
  await upload(file, file);
  expect(document.body.textContent).toContain("Setup 3 skipped");
  expect(document.body.textContent).toContain("On (detected)");
  await set("setup", "1");
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ vitality: 1 }, 1, undefined);
});

it("preserves defense on disagreement and keeps the review open if switching is cancelled", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 1 }, slot: 3, isDefense: true }))
    .mockResolvedValueOnce(Response.json({ tree: "Offense", ranks: { strength: 2 }, slot: 3, isDefense: false }));
  await upload(file, file);
  expect(document.body.textContent).toContain("disagree on AW defense");
  apply.mockReturnValueOnce(false);
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledWith({ vitality: 1, strength: 2 }, 3, undefined);
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  await set("AW defense", "true");
  await press("Apply to draft");
  expect(apply).toHaveBeenLastCalledWith({ vitality: 1, strength: 2 }, 3, true);
  expectPreviewsReleased(2);
});

it("keeps a zero rank separate from skipping it and restores the original scan after edits", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 0 } }));
  await upload(file);
  expect(document.querySelectorAll("button[data-tree]")).toHaveLength(1);
  expect(document.body.textContent).toContain("0 points");
  await press("Increase Vitality");
  expect(document.body.textContent).toContain("1 point");
  await press("Skip");
  expect(document.body.textContent).toContain("0 ranks selected");
  await press("Apply to draft");
  expect(apply).not.toHaveBeenCalled();
  await press("Restore");
  expect(document.body.textContent).toContain("1 rank selected");
  await press("Apply to draft");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ vitality: 0 }, 1, undefined);
});
