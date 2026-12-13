// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import axios from "axios";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import { RosterUpdateForm, type RosterScreenshotQuotaSummary } from "./RosterUpdateForm";

vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn(), reportClientError: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/UpdatedChampionItem", () => ({ UpdatedChampionItem: () => null }));

const quota: RosterScreenshotQuotaSummary = {
    limit: 5, remaining: 1, used: 4, resetAt: "2027-01-01T00:00:00.000Z",
    personalLifetimeMinor: 600, lifetimeThresholdMinor: 1000, lifetimeCheckoutMinor: 500,
    supportUrl: "/support",
};
const checkout = "https://checkout.stripe.com/c/pay/session";
let root: Root;
let container: HTMLDivElement;
const request = vi.fn();

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("URL", class extends URL {
        static createObjectURL = vi.fn(() => "blob:" + crypto.randomUUID());
        static revokeObjectURL = vi.fn();
    });
    vi.stubGlobal("fetch", request.mockReset());
    vi.spyOn(axios, "post").mockResolvedValue({ data: { count: 1 } });
    vi.mocked(captureClientEvent).mockReset();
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

const button = (text: string) => Array.from(container.querySelectorAll("button")).find(el => el.textContent === text)!;
const choose = async (count: number, type = "image/png") => {
    const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
    const files = Array.from({ length: count }, (_, i) => new File(["image"], `private-${i}.png`, { type }));
    Object.defineProperty(input, "files", { configurable: true, value: files });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
};

it("blocks unsupported images before checkout and lets the user replace them", async () => {
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(2, "image/gif");
    expect(container.textContent).toContain("Image 2: Use an original PNG, JPG or WebP");
    expect(button("Upload & Process").disabled).toBe(true);
    expect(button("Pay €5 once")).toBeUndefined();
    expect(captureClientEvent).not.toHaveBeenCalled();
    await act(async () => button("Clear selection").click());
    await choose(1);
    expect(button("Upload & Process").disabled).toBe(false);
    expect(container.textContent).not.toContain("Check your screenshots");
    expect(axios.post).not.toHaveBeenCalled();
});

it("shows guidance and the server retry balance even for a formerly silent zero result", async () => {
    mockImageProcessing();
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { count: 0, errors: [], quota } });
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, remaining: 2 }} />));
    await choose(2);
    await act(async () => button("Upload & Process").click());
    expect(container.textContent).toContain("No champions imported");
    expect(container.textContent).toContain("try a clear, uncropped screenshot");
    expect(container.textContent).toContain("1 free screenshot left");
    expect(button("Pay €5 once")).toBeUndefined();
    expect(button("Subscribe for €5/month")).toBeUndefined();
    expect(button("Upload & Process").disabled).toBe(true);
    await act(async () => button("Keep first image only").click());
    expect(container.textContent).not.toContain("No champions imported");
    expect(button("Upload & Process").disabled).toBe(false);
    expect(axios.post).toHaveBeenCalledOnce();
});

it("checks the allowance before compression, counts one view per blocked selection and offers a free reduction", async () => {
    await act(async () => root.render(<RosterUpdateForm quota={quota} targetPlayerId="other-player" compact />));
    await choose(1);
    expect(button("Upload & Process").disabled).toBe(false);
    await choose(1);
    await choose(1);
    expect(button("Upload & Process").disabled).toBe(true);
    expect(container.textContent).toContain("3 selected · 1 free this month");
    expect(container.textContent).toContain("your allowance");
    expect(container.textContent).toContain("€4 more");
    expect(container.textContent).toContain("minimum payment is €5");
    expect(container.querySelector('[role="progressbar"]')?.getAttribute("aria-valuetext")).toBe("€6 of €10");
    expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith(ProductEvents.rosterScreenshotLimitViewed, {
        source: "roster_screenshots", requested: 2, remaining: 1, on_behalf: true,
    });
    await act(async () => button("Keep first image only").click());
    expect(container.textContent).toContain("1 image selected");
    expect(button("Upload & Process").disabled).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
});

it("uses the quoted amount, preserves files across checkout and submits only after the user asks", async () => {
    vi.mocked(captureClientEvent).mockImplementation(() => { throw new Error("Telemetry unavailable"); });
    const tab = { opener: window, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    request.mockResolvedValueOnce(Response.json({ url: checkout }))
        .mockResolvedValueOnce(Response.json({ ...quota, unlimitedReason: "personal_lifetime_supporter" }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} targetPlayerId="other-player" />));
    await choose(2);
    await act(async () => button("Pay €5 once").click());
    expect(tab.opener).toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith(checkout);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ mode: "payment", amount: 5, source: "roster_screenshots", requested: 2, targetPlayerId: "other-player" });
    expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.rosterScreenshotCheckoutClicked, {
        source: "roster_screenshots", requested: 2, remaining: 1, mode: "payment", on_behalf: true,
    });
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(request).toHaveBeenLastCalledWith("/api/profile/roster/quota", { cache: "no-store" });
    expect(container.textContent).toContain("Uploads unlocked");
    expect(container.textContent).toContain("2 images selected");
    expect(axios.post).not.toHaveBeenCalled();
    mockImageProcessing();
    await act(async () => button("Upload & Process").click());
    const body = vi.mocked(axios.post).mock.calls[0][1] as FormData;
    expect(body.get("targetPlayerId")).toBe("other-player");
    expect(body.getAll("images")).toHaveLength(2);
    expect(container.textContent).toContain("Updated 1 Champions");
    expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.rosterScreenshotUploadResumed, {
        source: "roster_screenshots", requested: 2, remaining: 1, mode: "payment", on_behalf: true,
    });
});

function mockImageProcessing() {
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader) {
        this.onload?.({ target: this } as ProgressEvent<FileReader>);
    });
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
        queueMicrotask(() => this.dispatchEvent(new Event("load")));
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(cb => cb(new Blob(["jpeg"])));
}

it("retains a safe Stripe link if the subscription tab is blocked and supports a delayed webhook", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    request.mockResolvedValueOnce(Response.json({ url: checkout }))
        .mockResolvedValueOnce(Response.json(quota))
        .mockResolvedValueOnce(Response.json({ ...quota, unlimitedReason: "personal_supporter" }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(2);
    await act(async () => button("Subscribe for €5/month").click());
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ mode: "subscription", tierAmount: 5, source: "roster_screenshots", requested: 2 });
    expect(container.querySelector<HTMLAnchorElement>(`a[href="${checkout}"]`)?.rel).toBe("noopener noreferrer");
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(container.textContent).toContain("Access hasn’t updated yet");
    expect(button("Upload & Process").disabled).toBe(true);
    await act(async () => button("Check access").click());
    expect(button("Upload & Process").disabled).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
});

it("refreshes stale pricing, rejects unexpected redirects and keeps the selected files", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    request.mockResolvedValueOnce(Response.json({ error: "Changed amount" }, { status: 409 }))
        .mockResolvedValueOnce(Response.json({ ...quota, personalLifetimeMinor: 0, lifetimeCheckoutMinor: 1000 }))
        .mockResolvedValueOnce(Response.json({ url: "https://elsewhere.test/checkout" }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(2);
    await act(async () => button("Pay €5 once").click());
    expect(container.textContent).toContain("Changed amount");
    await act(async () => button("Pay €10 once").click());
    expect(container.textContent).toContain("Couldn’t start checkout");
    expect(container.querySelector('a[href*="elsewhere"]')).toBeNull();
    expect(container.textContent).toContain("2 images selected");
});

it("honors the server quota rejection when another tab has consumed the remaining allowance", async () => {
    mockImageProcessing();
    vi.mocked(axios.post).mockRejectedValueOnce({
        isAxiosError: true, response: { status: 403, data: { ...quota, reason: "free_limit_exceeded", requested: 2 } },
    });
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, remaining: 2 }} />));
    await choose(2);
    await act(async () => button("Upload & Process").click());
    expect(container.textContent).toContain("2 selected · 1 free this month");
    expect(button("Pay €5 once")).toBeTruthy();
    expect(button("Upload & Process").disabled).toBe(true);
});

it("keeps live checkout and donation links out of the beta uploader while allowing free uploads", async () => {
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, checkoutPreviewOnly: true }} />));
    await choose(2);
    expect(container.textContent).toContain("Beta preview only");
    expect(container.textContent).not.toContain("Subscribe");
    expect(container.querySelector('a[href="/support"]')).toBeNull();
    await act(async () => button("Keep first image only").click());
    expect(button("Upload & Process").disabled).toBe(false);
    expect(container.querySelector('a[href="/support"]')).toBeNull();
    expect(request).not.toHaveBeenCalled();
});

it("offers the existing support page and reset without inline checkout when no price is available", async () => {
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, remaining: 0, used: 5, lifetimeCheckoutMinor: null }} />));
    await choose(1);
    expect(container.textContent).toContain("5 free screenshots reset");
    expect(container.textContent).not.toContain("Subscribe");
    expect(container.textContent).not.toContain("Keep first");
    expect(container.querySelector('a[href="/support"]')?.getAttribute("target")).toBe("_blank");
    request.mockResolvedValueOnce(Response.json({ ...quota, remaining: 5, used: 0 }));
    await act(async () => button("Check access").click());
    expect(button("Upload & Process").disabled).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
});
