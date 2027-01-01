import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AdminSupportPage from "./page";

const m = vi.hoisted(() => ({ payments: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { supportDonation: { findMany: m.payments, count: async () => 0 } } }));
vi.mock("../actions", () => ({ ensureAdmin: async () => ({}) }));
vi.mock("@/lib/support-config", () => ({ getMonthlyTargetMinor: async () => 500, getCurrentMonthCoveredMinor: async () => 100 }));
vi.mock("../components/admin-header", () => ({ AdminHeader: () => null }));
vi.mock("../components/directory-pagination", () => ({ DirectoryPagination: () => null }));
vi.mock("../components/section-links", () => ({ SectionLinks: () => null }));
vi.mock("./target-form", () => ({ TargetForm: () => null }));
vi.mock("./unlinked-donation-linker", () => ({ UnlinkedDonationLinker: () => null }));

it("excludes suppressed subscribers and anonymizes monthly amounts", async () => {
  const payment = { id: "p", supporterName: "Hidden donor", createdAt: new Date(), amountMinor: 100, currency: "eur" };
  m.payments.mockResolvedValueOnce([
    { ...payment, anonymizedAt: new Date() },
    { ...payment, deletedAt: new Date() },
    { ...payment, consentRevoked: true },
    { ...payment, supporterName: "Shown donor" },
  ]).mockResolvedValue([]);
  const view = await AdminSupportPage({ searchParams: Promise.resolve({}) });
  expect(m.payments.mock.calls[1][0].where).toMatchObject({
    stripeSubscriptionId: { not: null }, deletedAt: null, anonymizedAt: null, consentRevoked: false,
  });
  const html = renderToStaticMarkup(view);
  expect(html).toContain("Shown donor");
  expect(html).not.toContain("Hidden donor");
});
