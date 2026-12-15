// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WarVideoDisplay, { type WarVideo } from "./WarVideoDisplay";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/UploadFightButton", () => ({ UploadFightButton: () => <button>Add video</button> }));

const fight = {
  war: { season: 65, warNumber: null, warTier: 1, enemyAlliance: "Offseason", mapType: "STANDARD" },
  attacker: { id: 1, name: "Silk", class: "SCIENCE", images: {}, tags: [] },
  defender: { id: 2, name: "Nova", class: "COSMIC", images: {}, tags: [] },
  death: 0, videos: [{ id: "v" }], prefightChampions: [],
};
const video = {
  id: "v", url: "https://youtu.be/123456789ab?t=5", visibility: "public", status: "PUBLISHED",
  submittedBy: { id: "p", ingameName: "Tester" }, createdAt: new Date("2026-03-13"),
  fights: [
    { ...fight, id: "first", node: { nodeNumber: 7 }, startSeconds: 0 },
    { ...fight, id: "second", node: { nodeNumber: 25 }, startSeconds: 400 },
  ],
} as unknown as WarVideo;

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  el = document.createElement("div");
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("plays a linked chapter first and lets the viewer switch or replay a fight from its matchup", () => {
  act(() => root.render(<WarVideoDisplay warVideo={video} initialFightId="second" isAdmin={false} canEdit={false} />));
  expect(el.querySelector("iframe")).toBeNull();
  expect(el.querySelector('[aria-pressed="true"]')?.textContent).toContain("06:40");
  act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(el.querySelector("iframe")!.src).toContain("&start=400");
  const holder = el.querySelector("iframe")!.parentElement!.parentElement!;
  holder.scrollIntoView = vi.fn();
  const first = el.querySelector<HTMLButtonElement>('button[aria-label="Play node 7 at 00:00"]')!;
  act(() => first.click());
  expect(holder.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  const frame = el.querySelector("iframe")!;
  expect(frame.src).toContain("&start=0");
  expect(first.getAttribute("aria-pressed")).toBe("true");
  act(() => first.click());
  expect(el.querySelector("iframe")).not.toBe(frame);
});

it("shows a solo matchup without redundant offseason text, video switching or unauthorized actions", () => {
  const single = { ...video, fights: [{ ...video.fights[0], startSeconds: null }] };
  act(() => root.render(<WarVideoDisplay warVideo={single} isAdmin={false} canEdit={false} />));
  expect(el.querySelector("h1")!.textContent?.match(/Offseason/g)).toHaveLength(1);
  expect(el.textContent).toContain("Solo");
  expect(el.textContent).not.toMatch(/Video 1|Add video|Edit|Approve|Reject/);
  expect(el.querySelector('a[href*="defender=Nova"]')?.getAttribute("href")).toContain("node=7");
  act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
  expect(el.querySelector("iframe")!.src).toContain("&start=5");
});

it("keeps other attempts linked to the fight and shows actions when permitted", () => {
  const attempts = { ...video, status: "UPLOADED", fights: [{ ...video.fights[0], canAddRecording: true,
    videos: [...video.fights[0].videos, { id: "another", description: null }] }] };
  act(() => root.render(<WarVideoDisplay warVideo={attempts} isAdmin canEdit />));
  expect(el.querySelector('a[href="/war-videos/another?fight=first"]')?.textContent).toContain("Video 2");
  expect(el.querySelector('a[href="/war-videos/v/edit"]')).toBeTruthy();
  expect(el.textContent).toContain("Add video");
  expect(el.textContent).toContain("Approve");
  expect(el.textContent).toContain("Reject");
});
