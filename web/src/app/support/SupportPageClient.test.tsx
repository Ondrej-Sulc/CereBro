// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import SupportPageClient from "./SupportPageClient";

vi.mock("@/app/actions/auth", () => ({ signInAction: vi.fn() }));
vi.mock("@/components/PageBackground", () => ({ default: () => null }));

afterEach(() => vi.unstubAllGlobals());

it("explains free manual setups and only promises Masteries imports at monthly checkout", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ supporters: [] })));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <SupportPageClient
        isLoggedIn={false}
        stripeCustomerId={null}
        coveredMinor={0}
        targetMinor={null}
        topSupporters={[]}
        subscriptionTierMinor={null}
        supporterRank={null}
        currentUserName={null}
        allianceScreenshotUnlock={{ thresholdMinor: 2500, windowDays: 30 }}
      />,
    ));
    expect(host.textContent).toContain("active personal monthly subscription at any tier");
    expect(host.textContent).toContain("edit and save your mastery setups manually for free");
    expect(host.textContent).toContain("and unlock Masteries screenshot imports");

    const once = [...host.querySelectorAll("button")].find(button => button.textContent === "One-time");
    await act(async () => once!.click());
    expect(host.textContent).toContain("Choose your amount");
    expect(host.textContent).toContain("New one-time donations do not unlock imports");
    expect(host.textContent).not.toContain("and unlock Masteries screenshot imports");
  } finally {
    await act(async () => root.unmount());
  }
});
