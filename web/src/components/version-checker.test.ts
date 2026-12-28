import { act, createElement } from "react";
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureDeploymentMismatchReload } from "@/lib/observability/client";
import { VersionChecker } from "./version-checker";

vi.mock("@/lib/observability/client", () => ({ captureDeploymentMismatchReload: vi.fn() }));

const pollMs = 120_000;
const reload = vi.fn();
const request = vi.fn<typeof fetch>();
let root: ReturnType<typeof KonvaRenderer.createContainer>;

function setHidden(hidden: boolean) {
  Object.assign(document, { hidden, visibilityState: hidden ? "hidden" : "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  request.mockImplementation(async () => Response.json({ version: "next" }, {
    headers: { "x-app-version": "next" },
  }));
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false, visibilityState: "visible" }));
  vi.stubGlobal("window", Object.assign(new EventTarget(), { location: { reload }, fetch: request }));
  vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => window.fetch(...args));
  const fail = (error: unknown) => { throw error; };
  root = KonvaRenderer.createContainer({}, 1, null, false, null, "", fail, fail, fail, () => {}, null);
  await act(async () => {
    KonvaRenderer.updateContainer(createElement(VersionChecker, { initialVersion: "current" }), root, null);
  });
});

afterEach(async () => {
  await act(async () => { KonvaRenderer.updateContainer(null, root, null); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("deployment updates", () => {
  it("keeps stale chunk recovery and its reload guard even if the tab is hidden", () => {
    setHidden(true);
    const error = Object.assign(new Event("error"), { message: "ChunkLoadError" });
    window.dispatchEvent(error);
    window.dispatchEvent(error);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(captureDeploymentMismatchReload).toHaveBeenCalledTimes(1);
  });

  it("starts hidden without polling and restores the original fetch on unmount", async () => {
    setHidden(true);
    await act(async () => {
      KonvaRenderer.updateContainer(createElement(VersionChecker, { initialVersion: "other" }), root, null);
    });
    await vi.advanceTimersByTimeAsync(pollMs);
    expect(request).not.toHaveBeenCalled();
    await act(async () => { KonvaRenderer.updateContainer(null, root, null); });
    expect(window.fetch).toBe(request);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(pollMs);
    expect(request).not.toHaveBeenCalled();
  });

  it("leaves hidden tabs idle across releases and checks as soon as they return", async () => {
    setHidden(true);
    await vi.advanceTimersByTimeAsync(3 * pollMs);
    expect(request).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledExactlyOnceWith("/api/version", expect.objectContaining({ cache: "no-store" }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(captureDeploymentMismatchReload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when an in-flight poll finishes after hiding", async () => {
    request.mockImplementationOnce(async () => {
      setHidden(true);
      return Response.json({ version: "next" }, { headers: { "x-app-version": "next" } });
    });
    await vi.advanceTimersByTimeAsync(pollMs);
    expect(request).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(captureDeploymentMismatchReload).not.toHaveBeenCalled();
  });

  it("ignores background response headers but still recovers visible tabs immediately", async () => {
    setHidden(true);
    const response = await window.fetch("/api/war-planning/fights");
    expect(response.ok).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(Response.json({ version: "current" }));
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    await window.fetch("/api/war-planning/fights");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("recovers on the next successful poll after a dropped request and a 503", async () => {
    request.mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(Response.json({ version: "next" }, { status: 503 }));
    await vi.advanceTimersByTimeAsync(2 * pollMs);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(pollMs);
    expect(request).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(captureDeploymentMismatchReload).toHaveBeenCalledExactlyOnceWith({
      source: "version_checker_poll", client_version: "current", server_version: "next",
    });
  });

  it("keeps polling visible tabs even without a version header", async () => {
    request.mockResolvedValueOnce(Response.json({ version: "next" }));
    await vi.advanceTimersByTimeAsync(pollMs);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
