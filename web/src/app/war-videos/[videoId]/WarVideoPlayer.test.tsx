// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import WarVideoPlayer from "./WarVideoPlayer";

it("plays a linked chapter first and lets the viewer switch or replay a fight", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    act(() => root.render(<WarVideoPlayer url="https://youtu.be/123456789ab?t=5" initialFightId="second"
      chapters={[{ id: "first", node: 7, startSeconds: 0 }, { id: "second", node: 25, startSeconds: 400 }]} />));
    expect(el.querySelector("iframe")).toBeNull();
    expect(el.querySelector('[aria-pressed="true"]')?.textContent).toContain("06:40");
    act(() => el.querySelector("button")!.click());
    expect(el.querySelector("iframe")!.src).toContain("&start=400");
    const first = el.querySelector("nav button") as HTMLButtonElement;
    act(() => first.click());
    const frame = el.querySelector("iframe")!;
    expect(frame.src).toContain("&start=0");
    act(() => first.click());
    expect(el.querySelector("iframe")).not.toBe(frame);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
