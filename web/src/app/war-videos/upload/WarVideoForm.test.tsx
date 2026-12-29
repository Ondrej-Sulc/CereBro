// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WarVideoForm } from "./WarVideoForm";
import { useWarVideoForm } from "./hooks/useWarVideoForm";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/observability/client", () => ({ reportClientError: vi.fn() }));

const player = { id: "p", ingameName: "Tester", allianceId: "a", alliance: { canUploadFiles: true }, battlegroup: 2 };
const nodes = [{ id: 101, nodeNumber: 7, description: null }, { id: 102, nodeNumber: 16, description: null }];
const props: ComponentProps<typeof WarVideoForm> = {
  token: "test", initialPlayers: [player], initialUserId: "p", initialNodes: nodes,
  initialChampions: [
    { id: 1, name: "Silk", class: "SCIENCE", images: {} },
    { id: 2, name: "Nova", class: "COSMIC", images: {} },
  ],
  preFilledFights: nodes.map(node => ({
    id: `fight-${node.nodeNumber}`, nodeId: node.id, attackerId: 1, defenderId: 2, player, death: 0,
    attemptNumber: 1, attemptCount: 1, attemptRevision: 0, contribution: null,
    battlegroup: 2, prefightChampions: [], war: { season: 69, warNumber: 2, warTier: 1, mapType: "STANDARD" },
  })),
};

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
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  push.mockReset();
  send.mockReset().mockResolvedValue({ ok: true, json: async () => ({ videoIds: ["v"], fightIds: ["fight-7"] }) });
  vi.stubGlobal("fetch", send);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const starts = () => [...el.querySelectorAll<HTMLInputElement>('input[aria-label^="Start time for"]')];
const reopen = (overrides = {}) => {
  act(() => root.render(null));
  act(() => root.render(<WarVideoForm {...props} {...overrides} />));
};

it("sends selected chapter times in fight order, independently for each clip", async () => {
  reopen();
  paste(inputs()[0], "https://youtu.be/first");
  click("Fight timestamps (optional)");
  paste(starts()[0], "1:60");
  paste(starts()[1], "1:05:03");
  expect(submit().disabled).toBe(true);
  act(() => checks()[0].click());
  expect(submit().disabled).toBe(false);
  act(() => checks()[0].click());
  paste(starts()[0], "0:00");
  click("Another video");
  paste(inputs()[1], "https://youtu.be/second");
  click("Fight timestamps (optional)");
  paste(starts()[2], "3:07");
  await act(async () => submit().click());
  expect(send.mock.calls.map(call => JSON.parse(call[1].body).startSeconds)).toEqual([[0, 3903], [187, null]]);
  expect(JSON.parse(send.mock.calls[0][1].body).fightUpdates[0]).not.toHaveProperty("recordings");
  expect(localStorage.length).toBe(0);
});

it("shows matching YouTube metadata and warns for visible attachments and repeated links", async () => {
  vi.useFakeTimers();
  send.mockResolvedValue({ ok: true, json: async () => ({ title: "Silk solo" }) });
  reopen({ preFilledFights: props.preFilledFights!.map((f, index) => index ? f : {
    ...f, existingRecordings: [{ id: "v", key: "youtube:123456789ab", description: "Existing replay" }],
  }) });
  paste(inputs()[0], "https://youtu.be/123456789ab?t=4");
  expect(el.textContent).toContain("Already attached to Node 7");
  expect(el.querySelector('img[src*="/123456789ab/"]')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  expect(el.textContent).toContain("Silk solo");
  expect(send).toHaveBeenCalledWith("/api/war-videos/preview", expect.objectContaining({ body: JSON.stringify({ id: "123456789ab", token: "test" }) }));
  act(() => checks()[0].click());
  expect(el.textContent).not.toContain("Already attached");
  click("Another video");
  paste(inputs()[1], "https://www.youtube.com/watch?v=123456789ab");
  expect(el.textContent).toContain("already in this list");
});

it("only restores confirmed link drafts for the same player and assignments, with current server metadata", async () => {
  reopen({ token: "secret-token", preFilledFights: props.preFilledFights!.map(f => ({
    ...f, existingRecordings: [{ id: "v", description: "server-only" }],
  })) });
  click("Per fight");
  act(() => checks()[0].click());
  click("Alliance");
  paste(inputs()[0], "https://youtu.be/123456789ab");
  click("Start time (optional)");
  paste(starts()[0], "0:17");
  expect(JSON.stringify(localStorage)).not.toMatch(/secret-token|server-only/);
  reopen({ initialUserId: "another" });
  expect(el.textContent).not.toContain("Restore draft");
  reopen({ preFilledFights: props.preFilledFights!.slice(0, 1) });
  expect(el.textContent).not.toContain("Restore draft");
  reopen();
  expect(el.textContent).toContain("Restore draft");
  expect(inputs()[0].value).toBe("");
  expect(send).not.toHaveBeenCalled();
  click("Restore draft");
  expect(el.textContent).not.toContain("server-only");
  expect(checks()[0].checked).toBe(false);
  expect(inputs()[0].value).toBe("https://youtu.be/123456789ab");
  await act(async () => submit().click());
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({ startSeconds: [17], token: "test", visibility: "alliance" });
  expect(localStorage.length).toBe(0);
});

it("discards drafts on request and ignores expired or malformed drafts", () => {
  reopen();
  paste(inputs()[0], "https://youtu.be/example");
  reopen();
  click("Discard");
  expect(inputs()[0].value).toBe("");
  expect(localStorage.length).toBe(0);
  paste(inputs()[0], "https://youtu.be/example");
  const key = localStorage.key(0)!;
  const entry = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify({ ...entry, expires: Date.now() - 10 }));
  reopen();
  expect(el.textContent).not.toContain("Restore draft");
  localStorage.setItem(key, "corrupt");
  reopen();
  expect(localStorage.length).toBe(0);
});

it("clears an existing timestamp and retains other chapters in edit mode", async () => {
  reopen({ mode: "edit", editVideoId: "v", initialVideo: { url: "https://youtu.be/example", visibility: "public" },
    preFilledFights: props.preFilledFights!.map((f, index) => ({ ...f, startSeconds: index ? 100 : 0 })) });
  click("Fight timestamps · 2 set");
  expect(starts().map(item => item.value)).toEqual(["00:00", "01:40"]);
  paste(starts()[1], "");
  expect(localStorage.length).toBe(0);
  await act(async () => submit().click());
  expect(JSON.parse(send.mock.calls[0][1].body).fights).toMatchObject([{ startSeconds: 0 }, { startSeconds: null }]);
});

it("recovers a manual multi-fight draft but never persists selected files", () => {
  reopen({ preFilledFights: null });
  click("Add another fight");
  click("File");
  const field = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(field, "files", { value: [new File(["demo"], "local-only.mp4")] });
  act(() => { field.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(localStorage.length).toBe(0);
  click("Link");
  paste(inputs()[0], "https://youtu.be/example");
  click("Fight timestamps (optional)");
  paste(starts()[1], "3:07");
  expect(JSON.stringify(localStorage)).not.toContain("local-only.mp4");
  reopen({ preFilledFights: null });
  click("Restore draft");
  click("Fight timestamps · 1 set");
  expect(starts()[1].value).toBe("3:07");
  expect(inputs()[0].value).toBe("https://youtu.be/example");
  click("File");
  expect(el.textContent).not.toContain("local-only.mp4");
});

it("supports submission without claiming to have saved a draft when storage is unavailable", async () => {
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
  try {
    reopen();
    await act(async () => paste(inputs()[0], "https://youtu.be/example"));
    expect(el.textContent).not.toContain("Link draft saved");
    await act(async () => submit().click());
    expect(push).toHaveBeenCalledWith("/war-videos/v");
  } finally {
    write.mockRestore();
  }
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

it("prioritizes Magneto and Odin among eligible prefights without reordering the full picker", () => {
  const choices = ["Alpha", "Beta", "Magneto (House Of X)", "Odin"].map((name, index) => ({
    ...props.initialChampions[0], id: index + 3, name, abilities: [{ ability: { name: "Pre-Fight Ability" } }],
  }));
  const initialChampions = [...choices, ...props.initialChampions];
  function PrefightNames() {
    const form = useWarVideoForm({ ...props, initialChampions, mode: "edit" });
    return <>{form.prefightChampions.map(c => c.name).join(", ")}</>;
  }
  act(() => root.render(<PrefightNames />));
  expect(el.textContent).toBe("Magneto (House Of X), Odin, Alpha, Beta");
  expect(initialChampions.map(c => c.id)).toEqual([3, 4, 5, 6, 1, 2]);
});

it("edits a single recording and keeps the existing fight IDs, prefights and visibility", async () => {
  act(() => root.render(<WarVideoForm {...props} mode="edit" editVideoId="v"
    preFilledFights={props.preFilledFights!.map(f => ({ ...f, prefightChampions: [{ id: 2 }, { id: 3 }] }))}
    initialVideo={{ url: "https://youtu.be/example", visibility: "alliance", description: "Test" }} />));
  expect(checks()).toHaveLength(0);
  expect(el.textContent).not.toContain("Another video");
  click("Increase deaths for Node 16");
  await act(async () => submit().click());
  expect(send).toHaveBeenCalledWith("/api/war-videos/v", expect.objectContaining({ method: "PATCH" }));
  const body = JSON.parse(send.mock.calls[0][1].body);
  expect(body).not.toHaveProperty("visibility");
  expect(body.fights[0]).not.toHaveProperty("prefightChampionIds");
  expect(body).toMatchObject({
    description: "Test", fights: [
      { id: "fight-7" }, { id: "fight-16", death: 1 },
    ],
  });
});

it.each(["private", "legacy"])("keeps a %s recording private on an unrelated edit", async visibility => {
  reopen({ mode: "edit", editVideoId: "v", initialVideo: { url: "https://youtu.be/example", visibility } });
  expect(el.textContent).toContain("Private video");
  click("Increase deaths for Node 16");
  await act(async () => submit().click());
  expect(JSON.parse(send.mock.calls[0][1].body)).not.toHaveProperty("visibility");
});
