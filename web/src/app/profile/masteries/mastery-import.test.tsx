// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MasteryImport } from "./mastery-import";

let root: Root;
let host: HTMLDivElement;
const apply = vi.fn();
const file = new File(["test"], "offense.png", { type: "image/png" });
const scan = () => Response.json({
  tree: "Offense", ranks: { strength: 1, courage: 3, pierce: 2, defense: 5, vitality: 9, recoil: 99 },
});

beforeEach(() => {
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

async function render(unlocked = true, playerId = "active") {
  await act(async () => root.render(<MasteryImport playerId={playerId} unlocked={unlocked} slot={1} presets={[]} apply={apply} />));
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

it("only offers a support link to locked players", async () => {
  await render(false);
  expect(host.querySelector('a[href="/support"]')?.getAttribute("aria-label")).toContain("Personal supporter");
  expect(host.querySelector("button,input")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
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
  expectPreviewsReleased(3);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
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

it.each(["close", "switch"])("aborts pending scans on %s and ignores late replies", async mode => {
  await render();
  await press("Import screenshots");
  let resolve!: (value: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await upload(file, file);
  if (mode === "close") await press("Cancel scan");
  else await render(true, "second");
  expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
  expectPreviewsReleased(1);
  await press("Import screenshots");
  await act(async () => resolve(scan()));
  expect(fetch).toHaveBeenCalledOnce();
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
