// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import type { ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { WarDefenseImportMode, WarDefenseImportPreview } from "@/lib/war-defense-import";
import { DefenderImportDialog } from "./defender-import-dialog";
import { useDefenderImportFeedback } from "./defender-import-feedback";
import { DefenderImportUnlockDialog } from "./defender-import-unlock-dialog";

vi.mock("@/components/comboboxes/ChampionCombobox", () => ({
  ChampionCombobox: ({ id, champions, value, onSelect, disabled }: {
    id: string;
    champions: ChampionComboboxOption[];
    value: string;
    onSelect: (value: string) => void;
    disabled: boolean;
  }) => (
    <select id={id} value={value} onChange={event => onSelect(event.target.value)} disabled={disabled}>
      <option value="">Choose defender</option>
      {champions.map(champion => <option key={champion.id} value={champion.id}>{champion.name}</option>)}
    </select>
  ),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn() }));
const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const champions = [{ id: 1, name: "Domino" }, { id: 2, name: "Photon" }, { id: 3, name: "Rhino" }];
const preview: WarDefenseImportPreview = {
  profileId: "officer",
  rows: [
    { node: 1, suggestedDefenderId: 1, currentDefenderId: null, review: false, ambiguousFight: false },
    { node: 2, suggestedDefenderId: 2, currentDefenderId: null, review: true, ambiguousFight: false },
    { node: 3, suggestedDefenderId: 2, currentDefenderId: 3, review: false, ambiguousFight: false },
    { node: 4, suggestedDefenderId: 1, currentDefenderId: null, review: false, ambiguousFight: true },
  ],
  missingCount: 46,
  unreadCount: 0,
  unavailablePortraits: 0,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const nodes = () => Array.from(dialog().querySelectorAll("tbody th"), node => Number(node.textContent));
const action = (label: string) => Array.from(dialog().querySelectorAll("button"))
  .find(button => button.textContent?.replace(/\s+/g, " ").trim() === label)!;
const checkbox = (node: number) => dialog().querySelector<HTMLButtonElement>(`[aria-label="Save defender on node ${node}"]`)!;

async function openImport(onSaved = vi.fn(), accessMode: WarDefenseImportMode = "paid") {
  await act(async () => root.render(<DefenderImportDialog warId="war" battlegroup={2} accessMode={accessMode} champions={champions} onSaved={onSaved} />));
  await act(async () => container.querySelector("button")!.click());
}

async function chooseScreenshots(count: number) {
  const input = dialog().querySelector<HTMLInputElement>("input[type=file]")!;
  const files = Array.from({ length: count }, (_, index) => new File(["image"], `war-${index}.png`, { type: "image/png" }));
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function pasteScreenshots(files: File[], items: { kind: string; getAsFile?: () => File }[] = []) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files, items } });
  const active = document.activeElement;
  const target = active && dialog().contains(active) ? active : dialog();
  await act(async () => target.dispatchEvent(event));
  return event.defaultPrevented;
}

it("explains the shared goal, time window and balance when import is locked", async () => {
  await act(async () => root.render(<DefenderImportUnlockDialog allianceId="alliance" support={{
    currentMonthMinor: 1000, thresholdMinor: 2500, windowDays: 30, unlocked: false,
  }} />));
  await act(async () => container.querySelector("button")!.click());
  expect(dialog().textContent).toContain("Unlock defender screenshot import");
  expect(dialog().textContent).toContain("Your alliance has used its one free war.");
  expect(dialog().querySelector('[role="progressbar"]')?.getAttribute("aria-valuetext")).toBe("€10 of €25");
  expect(dialog().textContent).toContain("shared €25 monthly support goal");
  expect(dialog().textContent).toContain("€15 more to unlock");
  expect(dialog().textContent).toContain("One-time donations count in a rolling 30-day window");
  expect(dialog().textContent).toContain("Each monthly plan counts once at its latest paid amount");
  expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportUnlockOpened, { alliance_id: "alliance" });
  const supportLink = dialog().querySelector<HTMLAnchorElement>('a[href="/support"]')!;
  expect(supportLink.textContent).toBe("Support CereBro");
  expect(dialog().querySelector('input[type="file"]')).toBeNull();
  supportLink.addEventListener("click", event => event.preventDefault(), { once: true });
  await act(async () => supportLink.click());
  expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.warDefenderImportSupportClicked, { alliance_id: "alliance" });
});

it("explains the free war before scanning and refreshes the planner once it starts", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(preview)));
  await openImport(vi.fn(), "trial_available");
  expect(dialog().textContent).toContain("Your alliance gets one free war.");
  expect(dialog().textContent).toContain("multiple batches across all three battlegroups");
  await chooseScreenshots(2);
  await act(async () => action("Scan for free").click());
  expect(dialog().textContent).toContain("Review enemy defenders");
  expect(refresh).toHaveBeenCalledTimes(1);
});

function TrialPlanner({ bg = 2, eligible = true }: { bg?: number; eligible?: boolean }) {
  const { showResult, notice } = useDefenderImportFeedback("war", eligible ? "alliance" : undefined);
  return <>
    <DefenderImportDialog key={bg} warId="war" battlegroup={bg} accessMode="trial_active" champions={champions}
      onSaved={result => showResult(result, bg)} />
    {notice}
  </>;
}

async function saveTrialBatch(result: object) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(preview)).mockResolvedValueOnce(Response.json(result)));
  await act(async () => container.querySelector("button")!.click());
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  await act(async () => checkbox(2).click());
  await act(async () => action("Save 2 defenders").click());
}

it("closes review and offers a member link for next war with the actual change count and exact shortfall", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await act(async () => root.render(<TrialPlanner />));
  await saveTrialBatch({ changed: 1, trialFunding: { currentMonthMinor: 2475, thresholdMinor: 2500 } });
  expect(dialog()).toBeNull();
  const notice = container.querySelector('[aria-label="Free war import"]')!;
  expect(notice.textContent).toContain("Saved 1 defender to BG 2");
  expect(notice.textContent).toContain("€24.75 of €25");
  expect(notice.textContent).toContain("€0.25");
  expect(notice.textContent).toContain("Monthly goal for next war");
  expect(notice.querySelector("a")?.getAttribute("href")).toBe("/support/alliance/alliance");
  expect(notice.textContent).not.toMatch(/sponsor for|give .* once|minute/i);
  expect(toast).not.toHaveBeenCalled();
  expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportTrialFundingShown,
    { alliance_id: "alliance", location: "trial_save", source: "alliance_support" });
  await act(async () => notice.querySelector<HTMLButtonElement>("button")!.click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(window.location.origin + "/support/alliance/alliance");
  expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.allianceSupportLinkCopied,
    { alliance_id: "alliance", location: "trial_save", source: "alliance_support" });
});

it("keeps one nonblocking receipt across battlegroups and respects dismissal for the rest of the war visit", async () => {
  const trial = { changed: 2, trialFunding: { currentMonthMinor: 0, thresholdMinor: 2500 } };
  await act(async () => root.render(<TrialPlanner />));
  await saveTrialBatch(trial);
  expect(container.textContent).toContain("€0 of €25");
  await act(async () => root.render(<TrialPlanner bg={3} />));
  await saveTrialBatch(trial);
  expect(container.textContent).toContain("Saved 2 defenders to BG 3");
  expect(captureClientEvent).toHaveBeenCalledOnce();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Dismiss funding summary"]')!.click());
  await act(async () => root.render(<TrialPlanner bg={1} />));
  await saveTrialBatch(trial);
  expect(container.querySelector('[aria-label="Free war import"]')).toBeNull();
  expect(toast).toHaveBeenCalledExactlyOnceWith({ title: "Saved 2 defenders to BG 1" });
  expect(captureClientEvent).toHaveBeenCalledOnce();
});

it("offers manual copy offline, records no false share and hides the receipt on a permission change", async () => {
  vi.mocked(captureClientEvent).mockImplementationOnce(() => { throw new Error("offline"); });
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  await act(async () => root.render(<TrialPlanner />));
  await saveTrialBatch({ changed: 2, trialFunding: { currentMonthMinor: 600, thresholdMinor: 2500 } });
  const notice = container.querySelector('[aria-label="Free war import"]')!;
  await act(async () => notice.querySelector<HTMLButtonElement>("button")!.click());
  expect(notice.querySelector("input")?.value).toBe(window.location.origin + "/support/alliance/alliance");
  expect(captureClientEvent).toHaveBeenCalledOnce();
  await act(async () => root.render(<TrialPlanner eligible={false} />));
  expect(container.querySelector("input, a")).toBeNull();
  expect(container.textContent).not.toContain("€");
});

it("uses ordinary confirmations for unchanged or already funded imports", async () => {
  await act(async () => root.render(<TrialPlanner />));
  await saveTrialBatch({ changed: 0 });
  await saveTrialBatch({ changed: 2 });
  expect(toast.mock.calls).toEqual([
    [{ title: "Selected defenders are already on the plan" }], [{ title: "Saved 2 defenders to BG 2" }],
  ]);
  expect(container.textContent).not.toContain("€");
  expect(captureClientEvent).not.toHaveBeenCalled();
});

it("rechecks access when returning to an open receipt and stops once the alliance is funded", async () => {
  const focus = () => window.dispatchEvent(new Event("focus"));
  await act(async () => root.render(<TrialPlanner />));
  focus();
  expect(refresh).not.toHaveBeenCalled();
  await saveTrialBatch({ changed: 1, trialFunding: { currentMonthMinor: 500, thresholdMinor: 2500 } });
  focus();
  expect(refresh).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("pooled at save");
  await act(async () => root.render(<TrialPlanner eligible={false} />));
  expect(container.querySelector('[aria-label="Free war import"]')).toBeNull();
  focus();
  expect(refresh).toHaveBeenCalledOnce();
  expect(captureClientEvent).toHaveBeenCalledOnce();
});

it("explains how to show node numbers before uploading and when none are found", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ ...preview, rows: [], missingCount: 50 })));
  await openImport();
  expect(dialog().textContent).toContain("three connected dots");
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  expect(dialog().textContent).toContain("three connected dots");
  expect(dialog().textContent).toContain("No node numbers detected");
  expect(dialog().textContent).not.toContain("50 missing nodes");
  expect(dialog().textContent).not.toContain("Save 0 defenders");
  expect(action("Change screenshots")).toBeTruthy();
});

it("adds multiple clipboard screenshots to one upload batch", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(preview));
  vi.stubGlobal("fetch", request);
  await openImport();
  const first = new File(["first"], "paste-1.png", { type: "image/png" });
  const second = new File(["second"], "paste-2.webp", { type: "image/webp" });

  expect(await pasteScreenshots([first])).toBe(true);
  expect(await pasteScreenshots([], [{ kind: "string" }, { kind: "file", getAsFile: () => second }])).toBe(true);
  expect(await pasteScreenshots([new File(["notes"], "notes.txt", { type: "text/plain" })])).toBe(false);
  expect(dialog().textContent).toContain("2 screenshots added");
  await act(async () => action("Scan screenshots").click());
  const form: FormData = request.mock.calls[0][1].body;
  expect(form.getAll("image").map(file => (file as File).name)).toEqual(["paste-1.png", "paste-2.webp"]);
});

it("keeps the existing screenshots when a paste would exceed the batch limit", async () => {
  await openImport();
  await chooseScreenshots(12);
  await pasteScreenshots([new File(["image"], "extra.png", { type: "image/png" })]);

  expect(dialog().querySelector('[role="alert"]')?.textContent).toBe("Choose up to 12 screenshots.");
  expect(dialog().textContent).toContain("12 screenshots added");
  expect(action("Scan screenshots").disabled).toBe(false);
});

it("lists the four missing nodes separately from the flagged matches and the save selection", async () => {
  const missing = [11, 26, 41, 46];
  const rows = getWarMapNodeNumbers("STANDARD").filter(node => !missing.includes(node)).map((node, index) => ({
    node, suggestedDefenderId: 1, currentDefenderId: null, review: index < 13, nodeNeedsReview: node === 2, ambiguousFight: false,
  }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
    ...preview, rows, missingCount: missing.length, unreadCount: 3,
  })));
  await openImport();
  await chooseScreenshots(7);
  await act(async () => action("Scan screenshots").click());

  const coverage = dialog().querySelector("details")!;
  expect(coverage.querySelector("summary")?.textContent).toContain("4 missing nodes");
  expect(coverage.querySelector("summary")?.textContent).toContain("11, 26, 41, 46");
  expect(dialog().textContent).toContain("46 of 50 nodes detected from 7 screenshots");
  expect(dialog().textContent).not.toContain("badges");
  expect(action("Flagged 13")).toBeTruthy();
  expect(action("Detected 46")).toBeTruthy();
  expect(action("Save 33 defenders")).toBeTruthy();
  expect(nodes()).toHaveLength(13);
  expect(checkbox(2).closest("tr")?.textContent).toContain("Check node number");
  expect(checkbox(1).closest("tr")?.textContent).toContain("Check champion");

  await act(async () => action("Detected 46").click());
  expect(nodes()).toEqual(rows.map(row => row.node));
  expect(coverage.querySelector("summary")?.textContent).toContain("11, 26, 41, 46");
});

it("keeps both warnings until corrected and reserves each available destination once", async () => {
  const rows = [12, 14].map(node => ({
    node, suggestedDefenderId: 1, currentDefenderId: node === 12 ? 2 : null,
    review: true, nodeNeedsReview: true, championNeedsReview: node === 12, ambiguousFight: false,
  }));
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...preview, rows, emptyNodes: [11, 13] }))
    .mockResolvedValueOnce(Response.json({ changed: 1 }));
  vi.stubGlobal("fetch", request);
  await openImport();
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  const row = checkbox(12).closest("tr")!;
  const nodeInput = (node: number) => dialog().querySelector<HTMLSelectElement>(`[aria-label="Correct node ${node}"]`)!;
  expect(row.textContent).toContain("Check node number");
  expect(row.textContent).toContain("Check champion");
  expect(row.textContent).toContain("Replaces Photon");
  const change = async (select: HTMLSelectElement, value: string) => act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await change(nodeInput(12), "11");
  expect(Array.from(nodeInput(14).options, option => option.value)).toEqual(["14", "13"]);
  expect(row.textContent).not.toContain("Check node number");
  expect(row.textContent).not.toContain("Replaces Photon");
  expect(row.textContent).toContain("Check champion");
  expect(checkbox(11).getAttribute("aria-checked")).toBe("false");
  await change(row.querySelector<HTMLSelectElement>('[id^="war-defender-"]')!, "3");
  expect(row.textContent).toContain("Selected");
  expect(dialog().textContent).toContain("1 of 2 flagged rows checked");
  await act(async () => action("Save 1 defender").click());
  expect(JSON.parse(request.mock.calls[1][1].body).selections).toEqual([
    { node: 11, defenderId: 3, expectedDefenderId: null },
  ]);
});

it("allows a misread number to be corrected even if that defender is already on the original node", async () => {
  const rows = [{ ...preview.rows[1], nodeNeedsReview: true, championNeedsReview: false, currentDefenderId: 2 }];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ ...preview, rows, emptyNodes: [12] })));
  await openImport();
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  expect(action("Flagged 1").getAttribute("aria-pressed")).toBe("true");
  expect(checkbox(2).disabled).toBe(true);
  const select = dialog().querySelector<HTMLSelectElement>('[aria-label="Correct node 2"]')!;
  await act(async () => {
    select.value = "12";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(checkbox(12).getAttribute("aria-checked")).toBe("true");
  await act(async () => {
    select.value = "2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(checkbox(2).disabled).toBe(true);
  expect(action("Save 0 defenders").disabled).toBe(true);
});

it("keeps an uncertain number unchecked after editing the champion", async () => {
  const rows = [{ ...preview.rows[1], nodeNeedsReview: true, championNeedsReview: true }];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ ...preview, rows })));
  await openImport();
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  const row = checkbox(2).closest("tr")!;
  const select = row.querySelector("select")!;
  await act(async () => {
    select.value = "3";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(checkbox(2).getAttribute("aria-checked")).toBe("false");
  expect(row.textContent).toContain("Check node number");
  expect(row.textContent).not.toContain("Check champion");
});

it("keeps selections across filters and requires review for replacements before saving", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(preview))
    .mockResolvedValueOnce(Response.json({ changed: 3 }));
  vi.stubGlobal("fetch", request);
  const onSaved = vi.fn();
  await openImport(onSaved);
  expect(action("Scan screenshots").disabled).toBe(true);

  await chooseScreenshots(7);
  expect(dialog().textContent).toContain("7 screenshots added");
  await act(async () => action("Scan screenshots").click());
  expect(dialog().textContent).toContain("4 of 50 nodes detected from 7 screenshots");
  expect(nodes()).toEqual([2, 3, 4]);
  expect(checkbox(3).getAttribute("aria-checked")).toBe("false");
  expect(checkbox(4).disabled).toBe(true);
  expect(dialog().textContent).toContain("Replaces Rhino");

  await act(async () => checkbox(2).click());
  await act(async () => action("Selected 2").click());
  expect(nodes()).toEqual([1, 2]);
  await act(async () => action("Detected 4").click());
  expect(nodes()).toEqual([1, 2, 3, 4]);
  await act(async () => checkbox(3).click());
  await act(async () => action("Save 3 defenders").click());
  const [url, options] = request.mock.calls[1];
  expect(url).toBe("/api/war-planning/defender-import?warId=war&battlegroup=2");
  expect(options.method).toBe("PUT");
  expect(JSON.parse(options.body)).toEqual({
    profileId: "officer",
    selections: [
      { node: 1, defenderId: 1, expectedDefenderId: null },
      { node: 2, defenderId: 2, expectedDefenderId: null },
      { node: 3, defenderId: 2, expectedDefenderId: 3 },
    ],
  });
  expect(onSaved).toHaveBeenCalledOnce();
});

it("opens the original screenshot from the number and portrait crops without losing edits", async () => {
  const createObjectURL = vi.fn((file: File) => `blob:${file.name}`);
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  const crop = "data:image/webp;base64,Y3JvcA==";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
    ...preview,
    rows: [{ ...preview.rows[1], screenshot: 2, evidence: crop, badgeEvidence: crop }],
  })));
  await openImport();
  await chooseScreenshots(2);
  await act(async () => action("Scan screenshots").click());
  const row = checkbox(2).closest("tr")!;
  const select = row.querySelector("select")!;
  await act(async () => {
    select.value = "3";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

  const source = row.querySelector<HTMLButtonElement>('[aria-label="View source screenshot for node 2"]')!;
  expect(Array.from(source.querySelectorAll("img"), img => img.alt)).toEqual([
    "Screenshot portrait on node 2", "Node badge read as 2",
  ]);
  await act(async () => source.click());

  const viewer = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1)!;
  expect(viewer().textContent).toContain("Screenshot 2 of 2");
  expect(viewer().querySelector('img[alt="war-1.png"]')?.getAttribute("src")).toBe("blob:war-1.png");
  const viewport = viewer().querySelector<HTMLElement>('[role="region"]')!;
  const imagePosition = viewport.firstElementChild as HTMLElement;
  for (const element of [viewport, imagePosition]) {
    Object.defineProperties(element, { offsetWidth: { value: 400 }, offsetHeight: { value: 250 } });
  }
  await act(async () => viewport.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true })));
  const zoomedPosition = imagePosition.style.transform;
  await act(async () => viewport.focus());
  expect(document.activeElement).toBe(viewport);
  await act(async () => viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
  expect(imagePosition.style.transform).not.toBe(zoomedPosition);
  await act(async () => viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })));
  expect(imagePosition.style.transform).toBe(zoomedPosition);
  await act(async () => viewer().querySelector<HTMLButtonElement>('[aria-label="Previous screenshot"]')!.click());
  expect(viewer().textContent).toContain("Screenshot 1 of 2");
  expect(viewer().querySelector('img[alt="war-0.png"]')?.getAttribute("src")).toBe("blob:war-0.png");
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:war-1.png");
  await act(async () => Array.from(viewer().querySelectorAll("button")).find(button => button.textContent?.includes("Back to review"))!.click());
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:war-0.png");
  expect(select.value).toBe("3");
  expect(checkbox(2).getAttribute("aria-checked")).toBe("true");

  await act(async () => action("View screenshots").click());
  expect(viewer().textContent).toContain("Screenshot 1 of 2");
});

it("selects and deselects eligible rows in the current view as one action", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    ...preview,
    rows: [
      ...preview.rows,
      { node: 5, suggestedDefenderId: null, currentDefenderId: null, review: true, ambiguousFight: false },
      { node: 6, suggestedDefenderId: 1, currentDefenderId: 1, review: false, ambiguousFight: false },
    ],
    missingCount: 44,
  })).mockResolvedValueOnce(Response.json({ changed: 3 }));
  vi.stubGlobal("fetch", request);
  await openImport();
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  expect(nodes()).toEqual([2, 3, 4, 5]);

  await act(async () => action("Select all").click());
  expect(checkbox(2).getAttribute("aria-checked")).toBe("true");
  expect(checkbox(3).getAttribute("aria-checked")).toBe("true");
  expect(checkbox(4).disabled).toBe(true);
  expect(checkbox(5).disabled).toBe(true);
  expect(dialog().textContent).toContain("1 existing defender selected for replacement");
  expect(request).toHaveBeenCalledOnce();

  await act(async () => action("Deselect all").click());
  expect(action("Save 1 defender").disabled).toBe(false);
  await act(async () => action("Detected 6").click());
  await act(async () => action("Select all").click());
  expect(checkbox(6).disabled).toBe(true);
  expect(checkbox(6).getAttribute("aria-checked")).toBe("false");
  await act(async () => action("Save 3 defenders").click());
  const body = JSON.parse(request.mock.calls[1][1].body);
  expect(body.selections.map(({ node }: { node: number }) => node)).toEqual([1, 2, 3]);
});

it("keeps a review open when the replacement screenshot batch exceeds the limit", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(preview));
  vi.stubGlobal("fetch", request);
  await openImport();
  await chooseScreenshots(1);
  await act(async () => action("Scan screenshots").click());
  await act(async () => checkbox(2).click());
  await chooseScreenshots(13);

  expect(dialog().querySelector('[role="alert"]')?.textContent).toBe("Choose up to 12 screenshots.");
  expect(nodes()).toEqual([2, 3, 4]);
  expect(checkbox(2).getAttribute("aria-checked")).toBe("true");
  expect(request).toHaveBeenCalledOnce();
});
