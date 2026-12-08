import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { ProductEvents } from "@/lib/observability/events";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  checkTarget: vi.fn(),
  preview: vi.fn(),
  startTrial: vi.fn(),
  save: vi.fn(),
  revalidate: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: mocks.capture }));
vi.mock("@/lib/war-defense-import-server", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/war-defense-import-server")>(),
  checkImportTarget: mocks.checkTarget,
  previewWarDefenseImport: mocks.preview,
  startWarDefenseImportTrial: mocks.startTrial,
  saveWarDefenseImport: mocks.save,
}));

import { POST, PUT } from "./route";
import { WarDefenseImportError } from "@/lib/war-defense-import-server";

const url = "https://cerebro.example/api/war-planning/defender-import?warId=war&battlegroup=2";
const actor = { id: "officer", allianceId: "alliance", isOfficer: true };
const allianceId = "target-alliance";
const selections = [{ node: 37, defenderId: 54, expectedDefenderId: null }];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(actor);
  mocks.checkTarget.mockResolvedValue({ allianceId, mode: "paid" });
  mocks.preview.mockResolvedValue({
    profileId: actor.id,
    rows: [
      { node: 37, suggestedDefenderId: 54, review: false },
      { node: 38, suggestedDefenderId: 55, review: true },
    ],
    missingCount: 48,
    unreadCount: 3,
    unavailablePortraits: 0,
  });
  mocks.save.mockResolvedValue({ changed: 1 });
});

async function uploadRequest() {
  const png = await sharp({ create: { width: 720, height: 330, channels: 3, background: "black" } }).png().toBuffer();
  const file = new File([new Uint8Array(png)], "war.png", { type: "image/png" });
  const form = new FormData();
  form.append("image", file);
  form.append("image", file);
  return { request: new NextRequest(url, { method: "POST", body: form }), png };
}

it("scans multiple screenshots and tracks aggregate review counts before any save", async () => {
  const { request, png } = await uploadRequest();
  const result = await POST(request);
  expect(result.status).toBe(200);
  expect(mocks.checkTarget).toHaveBeenCalledWith(expect.anything(), actor, "war");
  expect(mocks.preview).toHaveBeenCalledExactlyOnceWith(actor, { warId: "war", battlegroup: 2 }, [png, png]);
  expect(mocks.save).not.toHaveBeenCalled();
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

it("records a busy scan without sending the screenshot or error message to analytics", async () => {
  const { request } = await uploadRequest();
  mocks.checkTarget.mockResolvedValue({ allianceId, mode: "trial_available" });
  mocks.preview.mockRejectedValue(new WarDefenseImportError("Another batch is being scanned.", 429));

  await expect(POST(request)).resolves.toMatchObject({ status: 429 });
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportScanFinished, {
    alliance_id: allianceId,
    access_mode: "trial_available",
    screenshot_count: 2,
    outcome: "failure",
    status: 429,
    duration_ms: expect.any(Number),
  });
  expect(mocks.startTrial).not.toHaveBeenCalled();
});

it("claims one free war after a scan detects nodes and records the claim", async () => {
  const { request } = await uploadRequest();
  mocks.checkTarget.mockResolvedValue({ allianceId, mode: "trial_available" });
  mocks.startTrial.mockResolvedValue({ mode: "trial_active", started: true });

  await expect(POST(request)).resolves.toMatchObject({ status: 200 });
  expect(mocks.startTrial).toHaveBeenCalledExactlyOnceWith(actor, "war");
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportScanFinished, expect.objectContaining({
    alliance_id: allianceId,
    access_mode: "trial_active",
    free_war_started: true,
  }));
});

it("leaves the free war available when a scan finds no nodes", async () => {
  const { request } = await uploadRequest();
  mocks.checkTarget.mockResolvedValue({ allianceId, mode: "trial_available" });
  mocks.preview.mockResolvedValue({ profileId: actor.id, rows: [], missingCount: 50, unreadCount: 2, unavailablePortraits: 0 });

  await expect(POST(request)).resolves.toMatchObject({ status: 200 });
  expect(mocks.startTrial).not.toHaveBeenCalled();
});

it("rejects cross-site and wrong-profile saves before changing the plan", async () => {
  const body = JSON.stringify({ profileId: "other-profile", selections });
  await expect(PUT(new NextRequest(url, {
    method: "PUT", headers: { "Content-Type": "application/json", Origin: "https://other.example" }, body,
  }))).resolves.toMatchObject({ status: 403 });
  await expect(PUT(new NextRequest(url, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body,
  }))).resolves.toMatchObject({ status: 409 });
  expect(mocks.save).not.toHaveBeenCalled();
});

it("blocks locked alliances before scan processing or save", async () => {
  const error = "Your alliance has used its free war. Meet the monthly support goal to import defenders for this war.";
  mocks.checkTarget.mockRejectedValue(new WarDefenseImportError(error, 403));

  const scan = await POST(new NextRequest(url, { method: "POST" }));
  const save = await PUT(new NextRequest(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId: actor.id, selections }),
  }));
  expect(scan.status).toBe(403);
  expect(save.status).toBe(403);
  expect(await scan.json()).toEqual({ error });
  expect(await save.json()).toEqual({ error });
  expect(mocks.preview).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.capture).not.toHaveBeenCalled();
});

it("saves the reviewed selection to the targeted battlegroup", async () => {
  const result = await PUT(new NextRequest(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId: actor.id, selections }),
  }));
  expect(result.status).toBe(200);
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(actor, { warId: "war", battlegroup: 2 }, selections);
  expect(mocks.revalidate).toHaveBeenCalledWith("/planning/war");
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(ProductEvents.warDefenderImportSaveFinished, {
    alliance_id: allianceId,
    access_mode: "paid",
    selected_node_count: 1,
    changed_node_count: 1,
    outcome: "success",
    status: 200,
    duration_ms: expect.any(Number),
  });
});
