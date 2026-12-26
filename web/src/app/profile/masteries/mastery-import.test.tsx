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
  apply.mockReset();
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:http://localhost/image");
    static revokeObjectURL = vi.fn();
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(unlocked = true, playerId = "active") {
  await act(async () => root.render(<MasteryImport playerId={playerId} unlocked={unlocked} apply={apply} />));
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
  vi.mocked(fetch).mockResolvedValueOnce(scan())
    .mockResolvedValueOnce(Response.json({ tree: "Offense", ranks: { strength: 5 } }))
    .mockResolvedValueOnce(Response.json({ tree: "Defense", ranks: { vitality: 0 } }));
  await upload(file, file, file);
  expect(fetch).toHaveBeenCalledTimes(3);
  const [url, init] = vi.mocked(fetch).mock.calls[0];
  expect(url).toBe("/api/profile/masteries/screenshots");
  expect(init?.method).toBe("POST");
  expect((init?.body as FormData).get("playerId")).toBe("active");
  expect((init?.body as FormData).get("image")).toBe(file);
  expect(document.body.textContent).toContain("Duplicate Offense skipped");
  expect(apply).not.toHaveBeenCalled();
  await set("Courage", "1");
  await set("Pierce", "");
  await press("Apply 3 ranks");
  expect(apply).toHaveBeenCalledExactlyOnceWith({ strength: 1, courage: 1, vitality: 0 });
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("retains a successful scan after an unreadable image and lets the player start over", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(scan()).mockResolvedValueOnce(Response.json({ error: "Unreadable" }, { status: 422 }));
  await upload(file, file);
  expect(document.body.textContent).toContain("Unreadable");
  expect(document.body.textContent).toContain("Apply 3 ranks");
  await press("Start over");
  expect(apply).not.toHaveBeenCalled();
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
  expect(document.querySelector('input[type="file"]')).not.toBeNull();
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
  await press("Import screenshots");
  await act(async () => resolve(scan()));
  expect(fetch).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toContain("Apply 3 ranks");
  expect(apply).not.toHaveBeenCalled();
});

it("drops earlier results when server authorization changes", async () => {
  await render();
  await press("Import screenshots");
  vi.mocked(fetch).mockResolvedValueOnce(scan()).mockResolvedValueOnce(Response.json({ error: "Profile changed" }, { status: 409 }));
  await upload(file, file, file);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain("Profile changed");
  expect(document.body.textContent).not.toContain("Apply 3 ranks");
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
});
