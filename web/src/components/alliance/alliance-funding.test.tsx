// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { AllianceScreenshotUnlockStatus } from "@/lib/support-status";
import { AllianceFunding } from "./alliance-funding";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn() }));

const support: AllianceScreenshotUnlockStatus = {
  currentMonthMinor: 1250, thresholdMinor: 2500, windowDays: 30, unlocked: false,
  oneTimeMinor: 1250, monthlyMinor: 2500, checkoutPreviewOnly: false,
};
const request = vi.fn();
const url = "https://checkout.stripe.com/c/pay/example";
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request.mockReset());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const view = (overrides: Partial<AllianceScreenshotUnlockStatus> = {}) => act(async () => {
  root.render(<AllianceFunding allianceId="alliance" location="shared_page" support={{ ...support, ...overrides }} />);
});
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(el => el.textContent?.trim() === text);
const click = (text: string) => act(async () => button(text)!.click());

it("quotes the remaining amount, leaves the original tab open and waits for a verified status", async () => {
  const tab = { opener: window, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  request.mockResolvedValueOnce(Response.json({ url }));
  await view();
  await click("Give €12.50 once");
  expect(request.mock.calls[0][0]).toBe("/api/support/checkout-session");
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
    source: "alliance_support", allianceId: "alliance", mode: "payment", amount: 12.5,
  });
  expect(tab.opener).toBeNull();
  expect(tab.location.replace).toHaveBeenCalledWith(url);
  expect(captureClientEvent).toHaveBeenCalledWith(ProductEvents.allianceCheckoutClicked,
    { source: "alliance_support", alliance_id: "alliance", location: "shared_page", mode: "payment" });
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(refresh).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("€12.50 more to unlock");
  expect(button("Give €12.50 once")).toBeUndefined();
  await click("Check access");
  expect(refresh).toHaveBeenCalledTimes(2);
  const projectedLockAt = "2027-01-03T08:30:00.000Z";
  await view({ unlocked: true, currentMonthMinor: 2500, projectedLockAt });
  expect(container.querySelector("time")?.dateTime).toBe(projectedLockAt);
  expect(container.textContent).toContain("Alliance uploads unlocked");
  expect(container.querySelector("a[href]")).toBeNull();
  expect(button("Sponsor for €25/month")).toBeUndefined();
  await view({ unlocked: true, currentMonthMinor: 2500, projectedLockAt: null });
  expect(container.querySelector("time")).toBeNull();
  expect(container.textContent).toContain("subscriptions cover the goal");
});

it("discloses minimum charges and recurring terms, with a fallback if the tab is blocked", async () => {
  vi.spyOn(window, "open").mockReturnValue(null);
  vi.mocked(captureClientEvent).mockImplementationOnce(() => { throw new Error("offline"); });
  request.mockResolvedValueOnce(Response.json({ url }));
  await view({ currentMonthMinor: 2450, oneTimeMinor: 500 });
  expect(container.textContent).toContain("€0.50 more to unlock");
  expect(container.textContent).toContain("minimum one-time contribution is €5");
  expect(container.textContent).toContain("renews monthly until you cancel");
  await click("Sponsor for €25/month");
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
    source: "alliance_support", allianceId: "alliance", mode: "subscription", tierAmount: 25,
  });
  expect(container.textContent).toContain("blocked the new tab");
  expect(container.querySelector(`a[href="${url}"]`)?.getAttribute("rel")).toBe("noopener noreferrer");
  await click("Change choice");
  expect(button("Give €5 once")).toBeDefined();
});

it("refreshes stale quotes without retrying and rejects unexpected redirect hosts", async () => {
  const tab = { opener: null, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  request.mockResolvedValueOnce(Response.json({ error: "Your funding goal changed." }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ url: "https://checkout.stripe.com.invalid/checkout" }));
  await view();
  await click("Give €12.50 once");
  expect(container.querySelector("[role=alert]")?.textContent).toContain("goal changed");
  expect(refresh).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
  await click("Give €12.50 once");
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalledTimes(2);
  expect(container.querySelector("[role=alert]")?.textContent).toContain("Couldn’t open checkout");
});

it("copies only the funding page URL, with manual copy available when clipboard access fails", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await view({ checkoutPreviewOnly: true });
  expect(container.textContent).toContain("Live alliance checkout is disabled");
  expect(container.querySelector("a[href]")).toBeNull();
  expect(button("Give €12.50 once")).toBeUndefined();
  expect(button("Sponsor for €25/month")).toBeUndefined();
  await click("Copy link for Discord");
  const link = window.location.origin + "/support/alliance/alliance";
  expect(writeText).toHaveBeenCalledExactlyOnceWith(link);
  expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith(ProductEvents.allianceSupportLinkCopied,
    { alliance_id: "alliance", source: "alliance_support", location: "shared_page" });
  await click("Alliance link copied");
  expect(container.querySelector("input")?.value).toBe(link);
  expect(captureClientEvent).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});
