import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import { WarDefenseScreenshotReadError } from "@cerebro/core/services/warDefenseScreenshotService";
import { clearCache } from "@/lib/cache";
import { ProductEvents } from "@/lib/observability/events";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  analyze: vi.fn(),
  preparePortrait: vi.fn(),
  db: {
    war: { findUnique: vi.fn() },
    supportDonation: { findMany: vi.fn() },
    warDefenseImportTrial: { findUnique: vi.fn(), createMany: vi.fn() },
    champion: { findMany: vi.fn(), count: vi.fn() },
    warNode: { findMany: vi.fn() },
    warFight: { findMany: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  },
  revalidate: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: mocks.capture }));
vi.mock("@cerebro/core/services/warDefenseScreenshotService", async importOriginal => ({
  ...await importOriginal<typeof import("@cerebro/core/services/warDefenseScreenshotService")>(),
  analyzeWarDefenseScreenshots: mocks.analyze,
  prepareWarDefensePortrait: mocks.preparePortrait,
}));

import { POST, PUT } from "./route";

const url = "https://cerebro.example/api/war-planning/defender-import?warId=war&battlegroup=2";
const allianceId = "target-alliance";
const actor = { id: "officer", allianceId, isOfficer: true };
const selections = [{ node: 37, defenderId: 54, expectedDefenderId: null }];
const portrait = "data:image/webp;base64,cG9ydHJhaXQ=";
const badge = "data:image/webp;base64,YmFkZ2U=";
const missingNodes = getWarMapNodeNumbers("STANDARD").map(node => ({ node, status: "missing" }));
const analysis = {
  nodes: missingNodes.map(row => {
    if (row.node === 37) return { node: 37, status: "matched", candidate: { reference: "54" }, evidence: portrait, badgeEvidence: badge, screenshot: 2 };
    if (row.node === 38) return { node: 38, status: "matched", nodeNeedsReview: true, candidate: { reference: "55" } };
    return row;
  }),
  readings: [{ node: null }, { node: null }, { node: null }],
};

beforeEach(() => {
  vi.resetAllMocks();
  clearCache("war-defense-screenshot-portraits");
  clearCache("war-defense-portrait-", true);
  mocks.actor.mockResolvedValue(actor);
  mocks.db.war.findUnique.mockResolvedValue({ allianceId, status: "PLANNING", mapType: "STANDARD" });
  mocks.db.supportDonation.findMany.mockResolvedValue([
    { amountMinor: 2500, stripeSubscriptionId: null, createdAt: new Date(Date.now() - 60_000) },
  ]);
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue(null);
  mocks.db.warDefenseImportTrial.createMany.mockResolvedValue({ count: 1 });
  mocks.db.champion.findMany.mockResolvedValue([54, 55].map(id => ({
    id, class: "MUTANT", images: { p_128: `https://assets.example/${id}.png` },
  })));
  mocks.db.champion.count.mockResolvedValue(1);
  mocks.db.warNode.findMany.mockResolvedValue([{ id: 137, nodeNumber: 37 }]);
  mocks.db.warFight.findMany.mockResolvedValue([]);
  mocks.db.warFight.createMany.mockResolvedValue({ count: 1 });
  mocks.db.$transaction.mockImplementation(callback => callback(mocks.db));
  mocks.preparePortrait.mockImplementation(reference => ({ reference, colors: new Float32Array() }));
  mocks.analyze.mockResolvedValue(analysis);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([0]), { headers: { "content-type": "image/png" } })));
});

afterEach(() => vi.unstubAllGlobals());

async function uploadRequest() {
  const png = await sharp({ create: { width: 720, height: 330, channels: 3, background: "black" } }).png().toBuffer();
  const file = new File([new Uint8Array(png)], "war.png", { type: "image/png" });
  const form = new FormData();
  form.append("image", file);
  form.append("image", file);
  return { request: new NextRequest(url, { method: "POST", body: form }), png };
}

function saveRequest(profileId = actor.id, origin = "https://cerebro.example") {
  return new NextRequest(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ profileId, selections }),
  });
}

it("scans multiple screenshots and tracks aggregate review counts before any save", async () => {
  const { request, png } = await uploadRequest();
  const result = await POST(request);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    profileId: actor.id,
    rows: [
      { node: 37, suggestedDefenderId: 54, review: false, evidence: portrait, badgeEvidence: badge, screenshot: 2 },
      { node: 38, suggestedDefenderId: 55, review: true, nodeNeedsReview: true, championNeedsReview: false },
    ],
  });
  expect(mocks.analyze).toHaveBeenCalledExactlyOnceWith([png, png], [
    { reference: "54", colors: expect.any(Float32Array), championClass: "MUTANT" },
    { reference: "55", colors: expect.any(Float32Array), championClass: "MUTANT" },
  ], { includeEvidence: true });
  expect(mocks.db.warFight.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { warId: "war", battlegroup: 2, node: { nodeNumber: { in: getWarMapNodeNumbers("STANDARD") } } },
  }));
  expect(mocks.db.$transaction).not.toHaveBeenCalled();
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportScanFinished, {
    alliance_id: allianceId,
    access_mode: "paid",
    screenshot_count: 2,
    detected_node_count: 2,
    review_node_count: 1,
    missing_node_count: 48,
    unread_badge_count: 3,
    unavailable_portrait_count: 0,
    outcome: "success",
    status: 200,
    duration_ms: expect.any(Number),
  });
});

it("uses the current class when the catalog refreshes with cached portraits", async () => {
  const first = await uploadRequest();
  expect((await POST(first.request)).status).toBe(200);
  clearCache("war-defense-screenshot-portraits");
  mocks.db.champion.findMany.mockResolvedValueOnce([
    { id: 54, class: "MYSTIC", images: { p_128: "https://assets.example/54.png" } },
    { id: 55, class: "MUTANT", images: { p_128: "https://assets.example/55.png" } },
  ]);

  const second = await uploadRequest();
  expect((await POST(second.request)).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(mocks.preparePortrait).toHaveBeenCalledTimes(2);
  const [[, initial], [, refreshed]] = mocks.analyze.mock.calls;
  expect(initial[0]).toMatchObject({ reference: "54", championClass: "MUTANT" });
  expect(refreshed[0]).toMatchObject({ reference: "54", championClass: "MYSTIC" });
});

it("reports both review reasons and only offers unoccupied missing nodes for corrections", async () => {
  mocks.analyze.mockResolvedValueOnce({
    ...analysis, nodes: analysis.nodes.map(row => row.node === 38 ? { ...row, status: "review" } : row),
  });
  mocks.db.warFight.findMany.mockResolvedValue([
    { defenderId: 54, node: { nodeNumber: 40 } },
    { defenderId: null, node: { nodeNumber: 41 } },
    { defenderId: null, node: { nodeNumber: 41 } },
    { defenderId: null, node: { nodeNumber: 42 } },
  ]);
  const { request } = await uploadRequest();
  const result = await (await POST(request)).json();
  expect(result.rows[1]).toMatchObject({ nodeNeedsReview: true, championNeedsReview: true });
  expect(result.emptyNodes).toEqual(getWarMapNodeNumbers("STANDARD").filter(node => ![37, 38, 40, 41].includes(node)));
});

it("records a busy scan without sending the screenshot or error message to analytics", async () => {
  const [first, second] = await Promise.all([uploadRequest(), uploadRequest()]);
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<typeof analysis>();
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.analyze.mockImplementationOnce(() => {
    started.resolve();
    return finished.promise;
  });
  const firstScan = POST(first.request);
  try {
    await Promise.race([
      started.promise,
      firstScan.then(response => { throw new Error(`The first scan finished early with status ${response.status}.`); }),
    ]);
    await expect(POST(second.request)).resolves.toMatchObject({ status: 429 });
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportScanFinished, {
      alliance_id: allianceId,
      access_mode: "trial_available",
      screenshot_count: 2,
      outcome: "failure",
      status: 429,
      duration_ms: expect.any(Number),
    });
    expect(mocks.db.warDefenseImportTrial.createMany).not.toHaveBeenCalled();
  } finally {
    finished.resolve(analysis);
    await firstScan;
  }
});

it("returns a readable OCR budget error without starting the trial", async () => {
  const { request } = await uploadRequest();
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  const error = "This batch has too many node markers. Scan fewer screenshots at a time.";
  mocks.analyze.mockRejectedValueOnce(new WarDefenseScreenshotReadError(error));

  const result = await POST(request);
  expect(result.status).toBe(422);
  expect(await result.json()).toEqual({ error });
  expect(mocks.db.warDefenseImportTrial.createMany).not.toHaveBeenCalled();
});

it("claims one free war after a scan detects nodes and records the claim", async () => {
  const { request } = await uploadRequest();
  mocks.db.supportDonation.findMany.mockResolvedValue([]);

  await expect(POST(request)).resolves.toMatchObject({ status: 200 });
  expect(mocks.db.warDefenseImportTrial.createMany).toHaveBeenCalledExactlyOnceWith({
    data: { allianceId, warId: "war" }, skipDuplicates: true,
  });
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportScanFinished, expect.objectContaining({
    alliance_id: allianceId,
    access_mode: "trial_active",
    free_war_started: true,
  }));
});

it("leaves the free war available when a scan finds no nodes", async () => {
  const { request } = await uploadRequest();
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.analyze.mockResolvedValue({ nodes: missingNodes, readings: [] });

  await expect(POST(request)).resolves.toMatchObject({ status: 200 });
  expect(mocks.db.warDefenseImportTrial.createMany).not.toHaveBeenCalled();
});

it("rejects cross-site and wrong-profile saves before changing the plan", async () => {
  await expect(PUT(saveRequest(actor.id, "https://other.example"))).resolves.toMatchObject({ status: 403 });
  await expect(PUT(saveRequest("other-profile"))).resolves.toMatchObject({ status: 409 });
  expect(mocks.db.$transaction).not.toHaveBeenCalled();
});

it("blocks locked alliances before scan processing or save", async () => {
  const error = "Your alliance has used its free war. Meet the monthly support goal to import defenders for this war.";
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "used-war" });

  const scan = await POST(new NextRequest(url, { method: "POST" }));
  const save = await PUT(saveRequest());
  expect(scan.status).toBe(403);
  expect(save.status).toBe(403);
  expect(await scan.json()).toEqual({ error });
  expect(await save.json()).toEqual({ error });
  expect(mocks.analyze).not.toHaveBeenCalled();
  expect(mocks.db.$transaction).not.toHaveBeenCalled();
  expect(mocks.capture).not.toHaveBeenCalled();
});

it("saves the reviewed selection to the targeted battlegroup", async () => {
  const result = await PUT(saveRequest());
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ changed: 1 });
  expect(mocks.db.warFight.createMany).toHaveBeenCalledExactlyOnceWith({
    data: [{ warId: "war", battlegroup: 2, nodeId: 137, defenderId: 54 }],
  });
  expect(mocks.revalidate).toHaveBeenCalledWith("/planning/war");
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportSaveFinished, {
    alliance_id: allianceId,
    access_mode: "paid",
    alliance_cohort: expect.stringMatching(/^[a-f0-9]{64}$/),
    selected_node_count: 1,
    changed_node_count: 1,
    outcome: "success",
    status: 200,
    duration_ms: expect.any(Number),
  });
});

it("returns only the pooled progress at commit for an officer's useful free-war save", async () => {
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "war" });
  mocks.db.supportDonation.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
    { amountMinor: 2475, stripeSubscriptionId: null, createdAt: new Date(Date.now() - 60_000) },
  ]);
  const result = await PUT(saveRequest());
  expect(result.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await result.json()).toEqual({
    changed: 1, trialFunding: { currentMonthMinor: 2475, thresholdMinor: 2500 },
  });
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportSaveFinished, {
    alliance_id: allianceId, access_mode: "trial_active", changed_node_count: 1, outcome: "success",
    alliance_cohort: expect.stringMatching(/^[a-f0-9]{64}$/), trial_funding_eligible: true,
    selected_node_count: 1, status: 200, duration_ms: expect.any(Number),
  });
});

it("uses paid access if the goal is met between review and commit", async () => {
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "war" });
  mocks.db.supportDonation.findMany.mockResolvedValueOnce([]);
  expect(await (await PUT(saveRequest())).json()).toEqual({ changed: 1 });
  expect(mocks.capture).toHaveBeenCalledWith(ProductEvents.warDefenderImportSaveFinished, expect.objectContaining({
    access_mode: "paid", changed_node_count: 1,
  }));
});

it.each([
  { ...actor, isOfficer: false, isPlanner: true },
  { ...actor, allianceId: "other", isBotAdmin: true },
])("preserves planning access without disclosing the trial balance to $allianceId (officer $isOfficer)", async profile => {
  mocks.actor.mockResolvedValue(profile);
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "war" });
  expect(await (await PUT(saveRequest())).json()).toEqual({ changed: 1 });
});

it("omits trial funding when the save changes nothing or the caller cannot plan", async () => {
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "war" });
  mocks.db.warFight.findMany.mockResolvedValue([{ defenderId: 54, node: { nodeNumber: 37 } }]);
  expect(await (await PUT(saveRequest())).json()).toEqual({ changed: 0 });
  mocks.actor.mockResolvedValue({ ...actor, isOfficer: false });
  const denied = await PUT(saveRequest());
  expect(denied.status).toBe(403);
  expect(await denied.json()).not.toHaveProperty("trialFunding");
  expect(mocks.capture).toHaveBeenCalledOnce();
});
