// @vitest-environment jsdom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChampionClass } from "@prisma/client";
import fixture from "../../../../../../../src/tests/fixtures/champion-prestige-ascension.json";
import { GET } from "@/app/api/profile/champion-prestige/route";
import { PrestigeChartModal } from "./prestige-chart-modal";
import type { PrestigePoint, SigRecommendation } from "../../types";

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { championPrestige: { findMany: mocks.findMany } } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("next/image", () => ({ default: () => null }));
// Observe data delivered to the external chart library; keep the application chart/modal real.
vi.mock("recharts", () => ({
  Area: () => null, CartesianGrid: () => null, ReferenceLine: () => null,
  XAxis: () => null, YAxis: () => null, Tooltip: () => null, Legend: () => null,
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AreaChart: ({ data }: { data: PrestigePoint[] }) => <output>{JSON.stringify(data)}</output>,
}));

const recommendation: SigRecommendation = {
  championId: 1, championName: "Infamous Iron Man", championClass: ChampionClass.TECH,
  championImage: { hero: "", full_primary: "", full_secondary: "", p_32: "", s_32: "", p_64: "", s_64: "", p_128: "", s_128: "" },
  stars: 7, ascensionLevel: 2, rank: 4, fromSig: 199, toSig: 200,
  prestigeGain: 0, accountGain: 0, prestigePerSig: 0, reason: "already_top30", globalPrestigeRank: null, globalPrestigeRankTotal: null,
};
let root: Root;
const request = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request.mockReset());
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  mocks.findMany.mockResolvedValue(fixture.baseEndpoints);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it.each([[0, 34060], [1, 36780], [2, 39730]])("projects the A0 curve API response once for an A%s insight chart", async (ascensionLevel, expected) => {
  const response = await GET(new Request("https://example.test/api/profile/champion-prestige?championId=1&rarity=7&rank=4&ascensionLevel=2"));
  expect(response.status).toBe(200);
  const data: PrestigePoint[] = await response.json();
  expect(data).toHaveLength(201);
  expect(data[200]).toEqual({ sig: 200, prestige: 34060 });
  request.mockResolvedValue({ ok: true, json: async () => data } as Response);
  const render = () => root.render(<PrestigeChartModal rec={{ ...recommendation, ascensionLevel }} onClose={() => {}} />);
  await act(async () => render());
  await act(() => vi.dynamicImportSettled());
  const plotted = (): PrestigePoint[] => JSON.parse(document.querySelector("output")!.textContent!);
  expect(plotted()[200]).toEqual({ sig: 200, prestige: expected });
  await act(async () => render());
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("/api/profile/champion-prestige?championId=1&rarity=7&rank=4", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(plotted()[200].prestige).toBe(expected);
  expect(data[200].prestige).toBe(34060);
});

it("keeps lower-star chart prestige at base", async () => {
  request.mockResolvedValue(Response.json([{ sig: 200, prestige: 10000 }]));
  await act(async () => root.render(<PrestigeChartModal rec={{ ...recommendation, stars: 6, ascensionLevel: 1 }} onClose={() => {}} />));
  await act(() => vi.dynamicImportSettled());
  expect(JSON.parse(document.querySelector("output")!.textContent!)).toEqual([{ sig: 200, prestige: 10000 }]);
});

it("keeps a named dialog dismissible during a slow request and ignores its late response", async () => {
  let resolve!: (response: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
  const onClose = vi.fn(() => root.render(null));
  await act(async () => root.render(<PrestigeChartModal rec={recommendation} onClose={onClose} />));
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe(recommendation.championName);
  expect(dialog.querySelector('[role="status"]')?.className).toContain("h-[250px]");
  expect(dialog.querySelector("output")).toBeNull();
  await act(async () => { dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(onClose).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json([{ sig: 200, prestige: 10000 }])));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("recovers from a dropped request without dismissing the dialog", async () => {
  request.mockRejectedValueOnce(new TypeError("disconnected")).mockResolvedValueOnce(Response.json([{ sig: 200, prestige: 10000 }]));
  await act(async () => root.render(<PrestigeChartModal rec={recommendation} onClose={() => {}} />));
  const error = document.querySelector('[role="alert"]')!;
  expect(error.textContent).toContain("Could not load");
  await act(async () => error.parentElement!.querySelector("button")!.click());
  await act(() => vi.dynamicImportSettled());
  expect(request).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector("output")?.textContent).toContain("11660");
});

it("retries a failed chart import without refetching the curve", async () => {
  request.mockResolvedValueOnce(Response.json([{ sig: 200, prestige: 10000 }]));
  vi.doMock("../../prestige-curve-chart", () => { throw new Error("Chunk unavailable"); });
  try {
    await act(async () => root.render(<PrestigeChartModal rec={recommendation} onClose={() => {}} />));
    await act(() => vi.dynamicImportSettled());
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not load");
  } finally {
    vi.doUnmock("../../prestige-curve-chart");
  }
  await act(async () => document.querySelector<HTMLButtonElement>('[role="alert"] + button')!.click());
  await act(() => vi.dynamicImportSettled());
  expect(document.querySelector("output")?.textContent).toContain("11660");
  expect(request).toHaveBeenCalledOnce();
});
