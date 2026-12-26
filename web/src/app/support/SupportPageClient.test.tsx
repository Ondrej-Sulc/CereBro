// @vitest-environment jsdom
import { act, cloneElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import SupportPage from "./page";
import type SupportPageClient from "./SupportPageClient";

const account = vi.hoisted(() => ({ auth: vi.fn(), donations: vi.fn(), player: vi.fn(), progress: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: account.player }));
vi.mock("@/lib/support-status", () => ({ getAllianceScreenshotUnlockStatus: account.progress }));
vi.mock("@/auth", () => ({ auth: account.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { supportDonation: { findMany: account.donations } } }));
vi.mock("@/lib/support-config", () => ({
  getMonthlyTargetMinor: async () => null,
  getCurrentMonthCoveredMinor: async () => 0,
}));
vi.mock("@/lib/support-donations", () => ({ listTopSupporters: async () => [] }));
vi.mock("@/app/actions/auth", () => ({ signInAction: vi.fn() }));
vi.mock("@/components/PageBackground", () => ({ default: () => null }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderSupport(overrides: Partial<ComponentProps<typeof SupportPageClient>> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetch = vi.fn(async (url: string) => url === "/api/support/supporters"
    ? Response.json({ supporters: [] })
    : Response.json({ error: "Checkout unavailable" }, { status: 400 }));
  vi.stubGlobal("fetch", fetch);
  const host = document.createElement("div");
  const root = createRoot(host);
  const page = await SupportPage();
  await act(async () => root.render(cloneElement(page, overrides)));
  return {
    host,
    fetch,
    button: (label: string) => [...host.querySelectorAll("button")].find(button => button.textContent === label)!,
    unmount: () => act(async () => root.unmount()),
  };
}

it("compares all monthly upgrades with the free tools and distinguishes the shared alliance goal", async () => {
  const { host, unmount } = await renderSupport();
  try {
    const plan = host.querySelector('[aria-labelledby="membership-title"]')!;
    expect(plan.textContent).toContain("From €5/month");
    expect(plan.querySelectorAll("li")).toHaveLength(3);
    expect(plan.textContent).toContain("5 scans a month across web and Discord");
    expect(plan.textContent).toContain("Mastery screenshot imports");
    expect(plan.textContent).toContain("Manual editing and saving are free");
    expect(plan.textContent).toContain("Personal upgrade ideas");
    expect(plan.textContent).toContain("free Coverage overview");
    const goal = host.querySelector('[aria-labelledby="alliance-title"]')!.textContent;
    expect(goal).toContain("€25 in 30 days");
    expect(goal).toContain("unlimited roster and relic scans for everyone");
    expect(goal).toContain("defender imports");
    expect(goal).toContain("one free war");
    expect(goal).toContain("Mastery imports and personal Coverage ideas stay separate");
    expect(goal).toContain("Each subscription counts once");
    expect(host.querySelector('a[href^="/support/alliance/"]')).toBeNull();
  } finally {
    await unmount();
  }
});

it("explains one-time access at checkout without changing the amount or promising personal imports", async () => {
  const { host, button, fetch, unmount } = await renderSupport();
  try {
    expect(host.textContent).toContain("Sign in to link your support");
    expect(host.textContent).toContain("Guest payments won’t unlock benefits");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="€5 per month"]')!.click());
    await act(async () => button("One-time").click());
    expect(button("One-time").getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("count toward your alliance goal and unlock personal Coverage ideas for the rest of this month");
    expect(host.textContent).toContain("€10 in total contributions unlocks those ideas for life");
    expect(host.textContent).toContain("Personal screenshot access requires a subscription");
    expect(host.textContent).not.toContain("receive your subscription benefits");
    expect(host.querySelector<HTMLInputElement>("#donation-amount")?.value).toBe("5");
    const submit = () => host.querySelector("input, button[aria-label='€5 per month']")!.closest("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(fetch).toHaveBeenLastCalledWith("/api/support/checkout-session", expect.objectContaining({
      body: JSON.stringify({ mode: "payment", amount: 5 }),
    }));
    await act(async () => button("Monthly").click());
    expect(host.textContent).not.toContain("unlocks those ideas for life");
    await act(async () => { submit(); });
    expect(fetch).toHaveBeenLastCalledWith("/api/support/checkout-session", expect.objectContaining({
      body: JSON.stringify({ mode: "subscription", tierAmount: 5 }),
    }));
  } finally {
    await unmount();
  }
});

it.each([
  ["2027-03-26T22:59:59Z", true],
  ["2027-03-26T23:00:00Z", false],
] as const)("shows early donor access only through March 26 in Prague at %s", async (now, visible) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  const { host, unmount } = await renderSupport();
  try {
    expect(host.textContent?.includes("Already donated?")).toBe(visible);
    if (visible) {
      expect(host.textContent).toContain("26 Dec 2026, 15:48 (Prague time)");
      expect(host.textContent).toContain("through 26 Mar 2027");
    }
  } finally {
    await unmount();
  }
});

it("keeps an unconfirmed payment out of the active plan badge", async () => {
  account.auth.mockResolvedValueOnce({ user: { discordId: "member" } });
  account.donations.mockResolvedValueOnce([{
    stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", amountMinor: 500,
    stripeSubscriptionStatus: "active", status: "pending",
  }]);
  const { host, button, unmount } = await renderSupport();
  try {
    expect(host.textContent).toContain("Payment unconfirmed");
    expect(host.textContent).not.toContain("Active");
    expect(button("Manage subscription")).toBeDefined();
  } finally {
    await unmount();
  }
});

it("keeps billing controls available without labeling past-due plans active", async () => {
  const { host, button, unmount } = await renderSupport({
    isLoggedIn: true, stripeCustomerId: "cus_1", subscriptionTierMinor: 500, subscriptionStatus: "past_due",
  });
  try {
    expect(host.textContent).toContain("Payment past due");
    expect(host.textContent).not.toContain("Active");
    expect(button("Manage subscription")).toBeDefined();
    await act(async () => button("Make a one-time donation").click());
    expect(host.textContent).toContain("Personal screenshot access requires a subscription");
  } finally {
    await unmount();
  }
});

it("puts active billing and linked tools first, and previews only deliberate extra donations", async () => {
  const { host, button, unmount, fetch } = await renderSupport({
    isLoggedIn: true, stripeCustomerId: "cus_1", subscriptionTierMinor: 500, subscriptionStatus: "active",
    targetMinor: 10000, coveredMinor: 2000,
  });
  try {
    const plan = host.querySelector("section")!;
    expect(plan.textContent).toContain("Active");
    expect(plan.textContent).toContain("€5/month");
    expect(plan.textContent).not.toContain("From");
    expect([...plan.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual([
      "/profile/update", "/profile/masteries", "/champions?view=personal&insights=coverage",
    ]);
    expect(host.textContent).not.toContain("With your");
    const extra = button("Make a one-time donation");
    await act(async () => extra.click());
    expect(host.textContent).toContain("With your €10");
    await act(async () => extra.click());
    expect(host.textContent).not.toContain("With your");
    await act(async () => button("Manage subscription").click());
    expect(fetch).toHaveBeenLastCalledWith("/api/support/portal-session", expect.objectContaining({ method: "POST" }));
    expect(plan.querySelector('[role="alert"]')?.textContent).toContain("Checkout unavailable");
  } finally {
    await unmount();
  }
});

it.each([[1800, "€7 to go"], [3100, "Unlocked"]] as const)("shows progress only for the selected alliance at %s cents", async (funded, expected) => {
  account.auth.mockResolvedValueOnce({ user: { id: "member" } });
  account.player.mockResolvedValueOnce({ allianceId: "my-team", alliance: { name: "Test Alliance" } });
  account.progress.mockResolvedValueOnce({ currentMonthMinor: funded, thresholdMinor: 2500 });
  const { host, unmount } = await renderSupport();
  try {
    expect(account.progress).toHaveBeenCalledWith("my-team");
    const link = host.querySelector('a[href="/support/alliance/my-team"]')!;
    expect(link.textContent).toContain("Test Alliance");
    expect(link.textContent).toContain(expected);
    expect(link.textContent).not.toContain("€31");
  } finally {
    await unmount();
  }
});
