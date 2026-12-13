import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import AllianceFundingPage from "./page";

const { auth, player, support, redirect } = vi.hoisted(() => ({
  auth: vi.fn(), player: vi.fn(), support: vi.fn(), redirect: vi.fn(() => { throw new Error("redirect"); }),
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: player }));
vi.mock("@/lib/support-status", () => ({ getAllianceScreenshotUnlockStatus: support }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/components/alliance/alliance-funding", () => ({
  AllianceFunding: ({ allianceId, support }: { allianceId: string; support: { currentMonthMinor: number } }) =>
    <div>{allianceId} funded {support.currentMonthMinor}</div>,
}));

const render = async () => renderToStaticMarkup(await AllianceFundingPage({ params: Promise.resolve({ id: "team" }) }));

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ user: { id: "user" } });
  player.mockResolvedValue({ allianceId: "team", alliance: { name: "Team name" } });
  support.mockResolvedValue({ currentMonthMinor: 450 });
});

it("takes signed-out users back to the shared page after sign-in", async () => {
  auth.mockResolvedValue(null);
  await expect(render()).rejects.toThrow("redirect");
  expect(redirect).toHaveBeenCalledWith("/auth/signin?callbackUrl=%2Fsupport%2Falliance%2Fteam");
  expect(player).not.toHaveBeenCalled();
  expect(support).not.toHaveBeenCalled();
});

it.each([null, { allianceId: null }, { allianceId: "other", isBotAdmin: true, alliance: { name: "Elsewhere" } }])(
  "never loads funding for an unrelated active profile", async profile => {
    player.mockResolvedValue(profile);
    const markup = await render();
    expect(markup).toContain("Alliance members only");
    expect(markup).not.toContain("Elsewhere");
    expect(support).not.toHaveBeenCalled();
  },
);

it("loads funding for the member’s active alliance", async () => {
  const markup = await render();
  expect(support).toHaveBeenCalledExactlyOnceWith("team");
  expect(markup).toContain("Team name");
  expect(markup).toContain("team funded 450");
});
