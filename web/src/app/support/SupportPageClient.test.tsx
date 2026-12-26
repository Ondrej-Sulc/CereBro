// @vitest-environment jsdom
import { act, cloneElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import SupportPage from "./page";
import type SupportPageClient from "./SupportPageClient";

const account = vi.hoisted(() => ({ auth: vi.fn(), donations: vi.fn() }));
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
    expect(host.textContent).toContain("Every active monthly subscription includes all three upgrades, starting at €5/month");
    expect([...host.querySelectorAll("tr")].map(row => [...row.cells].map(cell => cell.textContent))).toEqual([
      ["Feature", "Free", "Monthly"],
      ["Roster & relic screenshots", "5 per month", "Unlimited"],
      ["Masteries", "Edit and save manually", "Screenshot imports"],
      ["Roster Coverage", "Overview", "Personal upgrade ideas"],
    ]);
    expect(host.textContent).toContain("share one allowance across the web and Discord");
    const goal = host.querySelector("h3")!.closest("section")!.textContent;
    expect(goal).toContain("€25 in a rolling 30-day window");
    expect(goal).toContain("every member gets unlimited roster and relic screenshots");
    expect(goal).toContain("import defender screenshots");
    expect(goal).toContain("one free war");
    expect(goal).toContain("does not unlock Masteries imports or personal Coverage ideas");
    expect(goal).toContain("Each subscription counts once");
  } finally {
    await unmount();
  }
});

it("explains one-time access at checkout without changing the amount or promising personal imports", async () => {
  const { host, button, fetch, unmount } = await renderSupport();
  try {
    expect(host.textContent).toContain("Sign in before checkout to receive your subscription benefits");
    expect(host.textContent).toContain("Guest payments do not count toward your account or alliance");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="€5 per month"]')!.click());
    await act(async () => button("One-time").click());
    expect(button("One-time").getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("count toward your alliance goal and unlock personal Coverage ideas for the rest of this calendar month");
    expect(host.textContent).toContain("€10 in total personal contributions for lifetime access to ideas");
    expect(host.textContent).toContain("does not lift your personal screenshot limit or unlock Masteries imports");
    expect(host.textContent).not.toContain("receive your subscription benefits");
    expect(host.querySelector<HTMLInputElement>("#donation-amount")?.value).toBe("5");
    const submit = () => host.querySelector("input, button[aria-label='€5 per month']")!.closest("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(fetch).toHaveBeenLastCalledWith("/api/support/checkout-session", expect.objectContaining({
      body: JSON.stringify({ mode: "payment", amount: 5 }),
    }));
    await act(async () => button("Monthly").click());
    expect(host.textContent).not.toContain("lifetime access to ideas");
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
    expect(button("Manage Subscription")).toBeDefined();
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
    expect(button("Manage Subscription")).toBeDefined();
    await act(async () => button("Want to give more? Make a one-time donation").click());
    expect(host.textContent).toContain("does not lift your personal screenshot limit or unlock Masteries imports");
  } finally {
    await unmount();
  }
});
