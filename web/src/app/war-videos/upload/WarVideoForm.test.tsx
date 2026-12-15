// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WarVideoForm } from "./WarVideoForm";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/observability/client", () => ({ reportClientError: vi.fn() }));

const player = { id: "p", ingameName: "Tester", alliance: { canUploadFiles: true }, battlegroup: 2 };
const nodes = [{ id: 101, nodeNumber: 7 }, { id: 102, nodeNumber: 16 }];
const props = {
  token: "test", initialPlayers: [player], initialUserId: "p", initialNodes: nodes,
  initialChampions: [
    { id: 1, name: "Silk", class: "SCIENCE", images: {} },
    { id: 2, name: "Nova", class: "COSMIC", images: {} },
  ],
  preFilledFights: nodes.map(node => ({
    id: `fight-${node.nodeNumber}`, nodeId: node.id, attackerId: 1, defenderId: 2, player, death: 0,
    battlegroup: 2, prefightChampions: [], war: { season: 69, warNumber: 2, warTier: 1, mapType: "STANDARD" },
  })),
} as unknown as ComponentProps<typeof WarVideoForm>;

let root: Root;
let el: HTMLDivElement;
const send = vi.fn();
const inputs = () => [...el.querySelectorAll<HTMLInputElement>('input[type="url"]')];
const checks = () => [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
const submit = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
function click(label: string) {
  const button = [...el.querySelectorAll("button")].find(b => b.textContent === label || b.getAttribute("aria-label") === label);
  act(() => button!.click());
}
function paste(input: HTMLInputElement, url: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, url);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  push.mockReset();
  send.mockReset().mockResolvedValue({ ok: true, json: async () => ({ videoIds: ["v"], fightIds: ["fight-7"] }) });
  vi.stubGlobal("fetch", send);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

it("only submits selected fights, preserving changes when a matchup is unchecked and restored", async () => {
  act(() => root.render(<WarVideoForm {...props} />));
  expect(el.textContent).toContain("Silk");
  expect(el.textContent).toContain("Tester");
  paste(inputs()[0], "https://youtu.be/example");
  click("Increase deaths for Node 7");
  act(() => checks()[0].click());
  act(() => checks()[1].click());
  expect(submit().disabled).toBe(true);
  act(() => checks()[0].click());
  await act(async () => submit().click());
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body).fightUpdates).toMatchObject([{ id: "fight-7", death: 1 }]);
  expect(push).toHaveBeenCalledWith("/war-videos/v");
});

it("retains separate clips and only requires links on included fights", async () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("Per fight");
  paste(inputs()[1], "https://youtu.be/second");
  expect(submit().disabled).toBe(true);
  act(() => checks()[1].click());
  act(() => checks()[1].click());
  expect(inputs()[1].value).toBe("https://youtu.be/second");
  act(() => checks()[0].click());
  click("Alliance");
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
    videoUrl: "https://youtu.be/second", visibility: "alliance", fightUpdates: [{ id: "fight-16" }],
  });
});

it("keeps successfully submitted clips locked on retry", async () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("Another video");
  paste(inputs()[0], "https://youtu.be/first");
  paste(inputs()[1], "https://youtu.be/second");
  send.mockResolvedValueOnce({ ok: true, json: async () => ({ videoIds: ["v"], fightIds: ["fight-7", "fight-16"] }) })
    .mockRejectedValueOnce(new Error("network error"));
  await act(async () => submit().click());
  expect(inputs()[0].disabled).toBe(true);
  expect(inputs()[1].disabled).toBe(false);
  expect(checks()[0].matches(":disabled")).toBe(true);
  await act(async () => submit().click());
  expect(send).toHaveBeenCalledTimes(3);
  expect(JSON.parse(send.mock.calls[2][1].body)).toMatchObject({
    videoUrl: "https://youtu.be/second", fightIds: ["fight-7", "fight-16"],
  });
});

it("only offers file upload when permitted, with alliance visibility by default", () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("File");
  expect(el.querySelector('input[type="file"]')).toBeTruthy();
  expect(el.textContent).toContain("Anyone with the direct link can watch");
  act(() => root.render(<WarVideoForm {...props} canUploadFilesOverride={false} />));
  expect(inputs()).toHaveLength(1);
  expect(el.querySelector('input[type="file"]')).toBeNull();
  expect(el.querySelector('button[aria-label="About file uploads"]')).toBeTruthy();
  expect([...el.querySelectorAll("button")].some(button => button.textContent === "File")).toBe(false);
});

it("clears and restores the entire selection without losing clips or death counts", () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("Per fight");
  paste(inputs()[0], "https://youtu.be/first");
  click("Increase deaths for Node 7");
  click("Clear all");
  expect(checks().every(box => !box.checked)).toBe(true);
  expect(submit().disabled).toBe(true);
  expect(inputs()).toHaveLength(0);
  click("Select all");
  expect(inputs()[0].value).toBe("https://youtu.be/first");
  expect(el.textContent).toContain("1 death");
  expect(checks().every(box => box.checked)).toBe(true);
});

it("jumps to the missing recording on a node and shows progress for the selected fights", () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("Per fight");
  paste(inputs()[0], "https://youtu.be/first");
  click("Another video");
  expect(el.textContent).toContain("Videos added for 0 of 2 fights");
  const target = inputs()[1];
  target.scrollIntoView = vi.fn();
  click("Node 7, missing video");
  expect(document.activeElement).toBe(target);
  paste(target, "https://youtu.be/second");
  expect(el.textContent).toContain("Videos added for 1 of 2 fights");
  inputs()[2].scrollIntoView = vi.fn();
  click("Go to missing link");
  expect(document.activeElement).toBe(inputs()[2]);
  act(() => checks()[1].click());
  expect(el.textContent).toContain("Videos added for 1 of 1 fight");
  expect(submit().disabled).toBe(false);
});

it("retains a chosen file when switching between link and file", () => {
  act(() => root.render(<WarVideoForm {...props} />));
  click("File");
  const file = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(file, "files", { value: [new File(["demo"], "node-seven.mp4", { type: "video/mp4" })] });
  act(() => { file.dispatchEvent(new Event("change", { bubbles: true })); });
  click("Link");
  expect(submit().disabled).toBe(true);
  click("File");
  expect(el.textContent).toContain("node-seven.mp4");
  expect(submit().disabled).toBe(false);
});

it("edits a single recording and keeps the existing fight IDs and visibility", async () => {
  act(() => root.render(<WarVideoForm {...props} mode="edit" editVideoId="v"
    initialVideo={{ url: "https://youtu.be/example", visibility: "alliance", description: "Test" }} />));
  expect(checks()).toHaveLength(0);
  expect(el.textContent).not.toContain("Another video");
  click("Increase deaths for Node 16");
  await act(async () => submit().click());
  expect(send).toHaveBeenCalledWith("/api/war-videos/v", expect.objectContaining({ method: "PATCH" }));
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
    visibility: "alliance", description: "Test", fights: [{ id: "fight-7" }, { id: "fight-16", death: 1 }],
  });
});
