// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { RosterUpdateForm } from "./RosterUpdateForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn(), reportClientError: vi.fn() }));

let root: Root | undefined;
afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it("hydrates the screenshot reset date across locales and a midnight timezone boundary", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let formatter = new Intl.DateTimeFormat("en-US", { timeZone: "UTC" });
    vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (this: Date) {
        return formatter.format(this);
    });
    const resetAt = "2027-01-01T00:00:00.000Z";
    const form = <RosterUpdateForm quota={{ limit: 5, remaining: 3, used: 2, resetAt, supportUrl: "/support" }} />;
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(form);
    const serverForm = container.querySelector("form");
    expect(container.querySelector("time")?.textContent).toBe("2027-01-01");

    formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Los_Angeles" });
    const recoveries: unknown[] = [];
    await act(async () => {
        root = hydrateRoot(container, form, { onRecoverableError: error => recoveries.push(error) });
    });
    expect(recoveries).toEqual([]);
    expect(container.querySelector("form")).toBe(serverForm);
    expect(container.textContent).toContain("Resets on 31/12/2026.");
    expect(container.querySelector("time")?.dateTime).toBe(resetAt);
});
