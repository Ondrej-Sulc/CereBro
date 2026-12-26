// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import axios from "axios";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import { diagnosticConsent } from "@/lib/roster-diagnostics";
import { RosterUpdateForm, type RosterScreenshotQuotaSummary } from "./RosterUpdateForm";

vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn(), reportClientError: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/UpdatedChampionItem", () => ({ UpdatedChampionItem: () => null }));

const quota: RosterScreenshotQuotaSummary = {
    limit: 5, remaining: 1, used: 4, resetAt: "2027-01-01T00:00:00.000Z",
    subscriptionCheckoutAvailable: true,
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
    expect(button("Subscribe for €5/month")).toBeUndefined();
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
    expect(button("Subscribe for €5/month")).toBeUndefined();
    expect(button("Upload & Process").disabled).toBe(true);
    await act(async () => button("Keep first image only").click());
    expect(container.textContent).not.toContain("No champions imported");
    expect(button("Upload & Process").disabled).toBe(false);
    expect(axios.post).toHaveBeenCalledOnce();
});

it.each([
    ["personal_supporter", "Your active personal subscription"],
    ["alliance_unlocked", "Your alliance reached €25 in support over the last 30 days"],
    ["personal_grace", "through March 26, 2027 (Prague time)"],
] as const)("shows why %s allows unlimited uploads without offering checkout", async (unlimitedReason, message) => {
    await act(async () => root.render(<RosterUpdateForm quota={{
        ...quota, unlimitedReason, graceExpiresAt: "2027-03-26T23:00:00.000Z",
    }} />));
    await choose(2);
    expect(container.textContent).toContain(message);
    if (unlimitedReason !== "personal_grace") expect(container.textContent).not.toContain("March");
    expect(button("Upload & Process").disabled).toBe(false);
    expect(button("Subscribe for €5/month")).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
});

it("checks the allowance before compression, counts one view per blocked selection and offers a free reduction", async () => {
    await act(async () => root.render(<RosterUpdateForm quota={quota} targetPlayerId="other-player" compact />));
    await choose(1);
    expect(button("Upload & Process").disabled).toBe(false);
    expect(container.textContent).toContain("4 of 5 free screenshots");
    expect(container.textContent).toContain("active personal subscription at any monthly tier");
    expect(container.textContent).not.toMatch(/lifetime|permanently/i);
    await choose(1);
    await choose(1);
    expect(button("Upload & Process").disabled).toBe(true);
    expect(container.textContent).toContain("3 selected · 1 free upload left this month");
    expect(container.textContent).toContain("your allowance");
    expect(container.textContent).toContain("€25 in alliance support over the last 30 days");
    expect(container.textContent).toContain("Renews monthly until you cancel");
    expect(container.textContent).not.toMatch(/lifetime|pay .*once/i);
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith(ProductEvents.rosterScreenshotLimitViewed, {
        source: "roster_screenshots", requested: 2, remaining: 1, on_behalf: true,
    });
    await act(async () => button("Keep first image only").click());
    expect(container.textContent).toContain("1 image selected");
    expect(button("Upload & Process").disabled).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
});

it("preserves files across subscription checkout and submits only after the user asks", async () => {
    vi.mocked(captureClientEvent).mockImplementation(() => { throw new Error("Telemetry unavailable"); });
    const tab = { opener: window, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    request.mockResolvedValueOnce(Response.json({ url: checkout }))
        .mockResolvedValueOnce(Response.json({ ...quota, unlimitedReason: "personal_supporter" }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} targetPlayerId="other-player" />));
    await choose(2);
    await act(async () => button("Subscribe for €5/month").click());
    expect(tab.opener).toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith(checkout);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ mode: "subscription", tierAmount: 5, source: "roster_screenshots", requested: 2, targetPlayerId: "other-player" });
    expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.rosterScreenshotCheckoutClicked, {
        source: "roster_screenshots", requested: 2, remaining: 1, mode: "subscription", on_behalf: true,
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
    expect(container.textContent).toContain("1 champion saved");
    expect(captureClientEvent).toHaveBeenLastCalledWith(ProductEvents.rosterScreenshotUploadResumed, {
        source: "roster_screenshots", requested: 2, remaining: 1, mode: "subscription", on_behalf: true,
    });
});

it("reuses the selected preview during processing and releases the next batch on unmount", async () => {
    mockImageProcessing();
    let finish!: () => void;
    vi.mocked(axios.post).mockReturnValueOnce(new Promise(resolve => {
        finish = () => resolve({ data: { count: 1 } });
    }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(1);
    const url = vi.mocked(URL.createObjectURL).mock.results[0].value;
    await act(async () => button("Upload & Process").click());
    const scanner = document.querySelector<HTMLElement>('[data-scan="roster"] [style]');
    expect(scanner?.style.backgroundImage).toContain(url);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(document.querySelector('[data-scan="roster"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    await choose(1);
    await act(async () => root.render(null));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});

function mockImageProcessing() {
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
        queueMicrotask(() => this.dispatchEvent(new Event("load")));
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(cb => cb(new Blob(["jpeg"])));
}

it("shares only the selected problem screenshot after an explicit choice, without scanning again", async () => {
    mockImageProcessing();
    const offers = [0, 1].map(imageIndex => ({ uploadId: "upload", imageIndex, reason: "empty", signature: "test" }));
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { count: 0, diagnostics: offers } });
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, remaining: 2 }} />));
    await choose(2);
    await act(async () => button("Upload & Process").click());
    expect(request).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Help improve recognition");
    await act(async () => button("Help improve recognition").click());
    expect(container.textContent).toContain("7 days");
    const selector = container.querySelector<HTMLSelectElement>('[aria-label="Screenshot to share"]')!;
    selector.value = "1";
    await act(async () => selector.dispatchEvent(new Event("change", { bubbles: true })));
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(new Response(null, { status: 201 }));
    await act(async () => button("Share this screenshot").click());
    const form = vi.mocked(axios.post).mock.calls[0][1] as FormData;
    expect(request).toHaveBeenCalledOnce();
    const [url, options] = request.mock.calls[0];
    expect(url).toBe("/api/profile/roster/diagnostics");
    expect(options.headers["x-roster-consent"]).toBe(diagnosticConsent);
    expect(JSON.parse(options.headers["x-roster-offer"])).toEqual(offers[1]);
    expect(options.body).toBe(form.getAll("images")[1]);
    expect(axios.post).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Image 2 shared");
});

it("keeps noise out of the success message and lets players return from review without losing a card", async () => {
    mockImageProcessing();
    const item = { stars: 7, rank: 4, champion: { id: 1, name: "High Evolutionary", class: "SCIENCE", images: {} } };
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { count: 2, added: [item, item], review: {
        playerId: "owner", choices: [{ id: 8, name: "Angela" }],
        slots: [{ imageIndex: 0, bounds: { x: 8, y: 30, width: 90, height: 110 }, confidence: "uncertain" }],
    } } });
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(1);
    await act(async () => button("Upload & Process").click());
    expect(container.textContent).toContain("1 champion saved");
    expect(container.textContent).toContain("High Evolutionary");
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector("details")?.open).toBe(false);
    await act(async () => button("Check 1 area").click());
    expect(container.textContent).not.toContain("High Evolutionary");
    expect(container.querySelector('input[type="search"]')).toBeNull();
    await act(async () => button("Find champion").click());
    expect(button("Angela")).toBeTruthy();
    await act(async () => button("Back").click());
    expect(button("Check 1 area")).toBeTruthy();
    expect(captureClientEvent).not.toHaveBeenCalled();
});

it("adds a missed card, reports the correction and releases the preview without another upload", async () => {
    mockImageProcessing();
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { count: 1, review: {
        playerId: "owner", choices: [{ id: 8, name: "Angela" }],
        slots: [{ imageIndex: 0, bounds: { x: 8, y: 30, width: 90, height: 110 }, confidence: "likely", rank: 6, stars: 4 }],
    } } });
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(1);
    await act(async () => button("Upload & Process").click());
    await act(async () => button("Review 1 card").click());
    await act(async () => button("Angela").click());
    expect(button("Add to roster").disabled).toBe(true);
    const rank = container.querySelectorAll<HTMLSelectElement>('[aria-label="Screenshot review"] select')[1];
    rank.value = "3";
    await act(async () => rank.dispatchEvent(new Event("change", { bubbles: true })));
    request.mockResolvedValueOnce(Response.json({ id: "new", stars: 4, rank: 3, champion: { id: 8, name: "Angela", class: "COSMIC", images: {} } }));
    await act(async () => button("Add to roster").click());
    expect(container.textContent).toContain("1 added manually");
    expect(container.textContent).toContain("Angela");
    expect(captureClientEvent).toHaveBeenLastCalledWith("roster_slot_reviewed", {
        confidence: "likely", outcome: "added",
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(axios.post).toHaveBeenCalledTimes(1);
});

it("offers likely cards first and checks for duplicates on the original roster without another scan", async () => {
    mockImageProcessing();
    const bounds = { x: 10, y: 20, width: 80, height: 100 };
    vi.mocked(axios.post).mockResolvedValueOnce({ data: { count: 1, review: {
        playerId: "teammate", choices: [{ id: 8, name: "Angela" }],
        slots: [
            { imageIndex: 0, bounds, confidence: "uncertain" },
            { imageIndex: 0, bounds, confidence: "likely", rank: 3, stars: 7 },
        ],
    } } });
    await act(async () => root.render(<RosterUpdateForm quota={quota} targetPlayerId="teammate" />));
    await choose(1);
    await act(async () => button("Upload & Process").click());
    expect(container.textContent).not.toContain("Issues Found");
    await act(async () => button("Review 1 card").click());
    expect(container.querySelector("canvas")).toBeTruthy();
    await act(async () => button("Angela").click());
    request.mockResolvedValueOnce(Response.json({ error: "Already in this roster." }, { status: 409 }));
    await act(async () => button("Add to roster").click());
    expect(container.textContent).toContain("Already in this roster");
    expect(button("Add to roster")).toBeUndefined();
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
        createOnly: true, targetPlayerId: "teammate", championId: 8, rank: 3, stars: 7,
    });
    expect(request.mock.calls[0][0]).toBe("/api/profile/roster/add");
    await act(async () => button("Skip").click());
    expect(container.querySelector("canvas")).toBeNull();
    await act(async () => button("Check 1 area").click());
    await act(async () => button("Not a card").click());
    expect(captureClientEvent).toHaveBeenLastCalledWith("roster_slot_reviewed", {
        confidence: "uncertain", outcome: "not_card",
    });
    expect(axios.post).toHaveBeenCalledTimes(1);
});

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

it("refreshes after a checkout conflict, rejects unexpected redirects and keeps the selected files", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    request.mockResolvedValueOnce(Response.json({ error: "Payment pending" }, { status: 409 }))
        .mockResolvedValueOnce(Response.json(quota))
        .mockResolvedValueOnce(Response.json({ url: "https://elsewhere.test/checkout" }));
    await act(async () => root.render(<RosterUpdateForm quota={quota} />));
    await choose(2);
    await act(async () => button("Subscribe for €5/month").click());
    expect(container.textContent).toContain("Payment pending");
    expect(request).toHaveBeenLastCalledWith("/api/profile/roster/quota", { cache: "no-store" });
    await act(async () => button("Subscribe for €5/month").click());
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
    expect(container.textContent).toContain("2 selected · 1 free upload left this month");
    expect(button("Subscribe for €5/month")).toBeTruthy();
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

it.each([false, undefined])("offers support and reset without inline checkout when availability is %s", async subscriptionCheckoutAvailable => {
    await act(async () => root.render(<RosterUpdateForm quota={{ ...quota, remaining: 0, used: 5, subscriptionCheckoutAvailable }} />));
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
