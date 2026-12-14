// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import axios from "axios";
import { DebugRosterForm } from "./DebugRosterForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("react-zoom-pan-pinch", () => ({ TransformWrapper: () => null }));

let root: Root;
let host: HTMLDivElement;
const copy = { id: crypto.randomUUID(), imageIndex: 2, reason: "false_alarm", sharedAt: new Date(), expiresAt: new Date(Date.now() + 86400000) };
const button = (label: string) => Array.from(document.querySelectorAll("button")).find(
  node => node.textContent === label || node.getAttribute("aria-label") === label,
)!;
const click = (label: string) => act(async () => button(label).click());

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:local");
    static revokeObjectURL = vi.fn();
  });
  vi.spyOn(axios, "post").mockResolvedValue({ data: { results: [
    { success: true, fileName: "Shared screenshot", debug: "image", grid: [{ championName: "High Evolutionary" }] },
  ] } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<DebugRosterForm shared={[copy]} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("queues a reference once, never fetches a preview, and releases the button after removal", async () => {
  const add = button("Add to queue");
  await act(async () => { add.click(); add.click(); });
  expect(host.textContent).toContain("Screenshot queue (1)");
  expect(button("Queued").disabled).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  await click("Remove shared image 3");
  expect(button("Add to queue").disabled).toBe(false);
  await click("Add to queue");
  await click("Process & Debug");
  const form = vi.mocked(axios.post).mock.calls[0][1] as FormData;
  expect([...form.entries()]).toEqual([["diagnosticIds", copy.id]]);
  expect(host.textContent).toContain("High Evolutionary");
  expect(host.textContent).toContain("Screenshot queue (0)");
  await click("Expand debug image");
  expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  await click("Close debug image");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("clears unavailable items without showing a broken image or viewer", async () => {
  vi.mocked(axios.post).mockResolvedValueOnce({ data: { results: [
    { success: false, fileName: "Shared screenshot", error: "This shared screenshot is no longer available." },
  ] } });
  await click("Add to queue");
  await click("Process & Debug");
  expect(host.textContent).toContain("no longer available");
  expect(host.textContent).toContain("Screenshot queue (0)");
  expect(button("Expand debug image")).toBeUndefined();
});

it("keeps a single local preview for identical files with different names", async () => {
  const input = host.querySelector("input")!;
  const files = ["a.png", "b.png"].map(name => Object.assign(new File(["test"], name, { type: "image/png" }), {
    arrayBuffer: async () => new TextEncoder().encode("test").buffer,
  }));
  Object.defineProperty(input, "files", { value: files });
  const hashes = vi.spyOn(crypto.subtle, "digest");
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(hashes).toHaveBeenCalledTimes(2));
    await Promise.all(hashes.mock.results.map(result => result.value));
  });
  expect(host.textContent).toContain("Screenshot queue (1)");
  expect(URL.createObjectURL).toHaveBeenCalledOnce();
});
