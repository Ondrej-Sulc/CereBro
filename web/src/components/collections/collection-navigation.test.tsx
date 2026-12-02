// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OwnedOnlyFilter } from "@/app/profile/roster/components/roster-filter-fields";
import { useQuestChampionFilter } from "@/hooks/use-quest-champion-filter";
import { rosterOwnershipPreferenceCookie, type CollectionView } from "@/lib/collection-view";
import { CollectionHeading, CollectionMemoryProvider, CollectionScreen, useRosterOwnershipPreference } from "./collection-navigation";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams(window.location.search) }));

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  router.push.mockClear();
  document.cookie = "cerebro-champions-view=; Path=/; Max-Age=0";
  for (const profileId of ["one", "two"]) {
    document.cookie = `${rosterOwnershipPreferenceCookie(profileId)}=; Path=/; Max-Age=0`;
  }
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderChampions(view: CollectionView, signedIn = true, canUsePersonal = true) {
  await act(async () => root.render(
    <CollectionMemoryProvider>
      <CollectionScreen key={view} section="champions" view={view} profileId="one" signedIn={signedIn} canUsePersonal={canUsePersonal}>
        <CollectionHeading />
      </CollectionScreen>
    </CollectionMemoryProvider>,
  ));
}

const questTags = [{ name: "Hero" }];

function RosterOwnership({ initialShowUnowned }: { initialShowUnowned: boolean }) {
  const ownership = useRosterOwnershipPreference(initialShowUnowned);
  useQuestChampionFilter(questTags, ownership.setQuestShowUnowned);
  return <OwnedOnlyFilter showUnowned={ownership.showUnowned} onChange={ownership.onShowUnownedChange} />;
}

async function renderRosterOwnership(profileId: string, initialShowUnowned: boolean, visit = 0) {
  await act(async () => root.render(
    <CollectionMemoryProvider key={visit}>
      <CollectionScreen key={profileId} section="champions" view="personal" profileId={profileId} signedIn canUsePersonal>
        <RosterOwnership initialShowUnowned={initialShowUnowned} />
      </CollectionScreen>
    </CollectionMemoryProvider>,
  ));
}

const ownedOnly = () => document.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
const ownedOnlyCookie = (profileId: string, showUnowned: boolean) =>
  `${rosterOwnershipPreferenceCookie(profileId)}=${showUnowned}`;

it("remembers Owned only for the active roster across navigation and a fresh page load", async () => {
  window.history.replaceState(null, "", "/champions?view=personal");
  await renderRosterOwnership("one", true);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("false");
  await act(async () => ownedOnly().click());
  expect(document.cookie).toContain(ownedOnlyCookie("one", false));

  await renderRosterOwnership("two", true);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("false");
  await renderRosterOwnership("one", true);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("true");

  const initialShowUnowned = !document.cookie.split("; ").includes(ownedOnlyCookie("one", false));
  await renderRosterOwnership("one", initialShowUnowned, 1);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("true");
  await act(async () => ownedOnly().click());
  expect(document.cookie).toContain(ownedOnlyCookie("one", true));
});

it("applies a quest link's ownership filter without replacing the saved choice", async () => {
  window.history.replaceState(null, "", "/champions?view=personal");
  await renderRosterOwnership("one", true);
  await act(async () => ownedOnly().click());

  window.history.replaceState(null, "", '/champions?view=personal&questGate=1&unowned=true&tags=' + encodeURIComponent('["Hero"]'));
  await renderRosterOwnership("one", true);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("false");
  expect(document.cookie).toContain(ownedOnlyCookie("one", false));

  window.history.replaceState(null, "", "/champions?view=personal");
  await renderRosterOwnership("one", true);
  expect(ownedOnly().getAttribute("aria-pressed")).toBe("true");
});

const destination = () => document.querySelector<HTMLAnchorElement>('nav[aria-label="Champion pages"] a')!;

it("renders one page title and one link to the other champion page, with separate saved URLs", async () => {
  window.history.replaceState(null, "", "/champions?view=catalog&ascensionEligible=true");
  await renderChampions("catalog");
  expect(document.querySelector("h1")?.textContent).toBe("All Champions");
  expect(document.querySelectorAll("nav a")).toHaveLength(1);
  expect(destination().textContent).toBe("My Roster");
  expect(destination().getAttribute("href")).toBe("/champions?view=personal");
  await act(async () => destination().click());
  expect(router.push).toHaveBeenLastCalledWith("/champions?view=personal", { scroll: false });
  expect(document.cookie).toContain("cerebro-champions-view=personal");

  window.history.replaceState(null, "", "/champions?view=personal&insights=true");
  await renderChampions("personal");
  expect(document.querySelector("h1")?.textContent).toBe("My Roster");
  expect(document.querySelectorAll("nav a")).toHaveLength(1);
  expect(destination().textContent).toBe("All Champions");
  expect(destination().getAttribute("href")).toBe("/champions?view=catalog");
  await act(async () => destination().click());
  expect(router.push).toHaveBeenLastCalledWith("/champions?view=catalog&ascensionEligible=true", { scroll: false });

  window.history.replaceState(null, "", "/champions?view=catalog&ascensionEligible=true");
  await renderChampions("catalog");
  await act(async () => destination().click());
  expect(router.push).toHaveBeenLastCalledWith("/champions?view=personal&insights=true", { scroll: false });
});

it.each([
  { signedIn: false, label: "Sign in", href: "/auth/signin?callbackUrl=%2Fchampions%3Fview%3Dpersonal" },
  { signedIn: true, label: "Choose profile", href: "/profile" },
])("guides users to the correct prerequisite when they lack a roster (signed in: $signedIn)", async ({ signedIn, label, href }) => {
  await renderChampions("catalog", signedIn, false);
  await act(async () => destination().click());
  const prompt = document.querySelector('[role="status"] a');
  expect(prompt?.textContent).toBe(label);
  expect(prompt?.getAttribute("href")).toBe(href);
  expect(router.push).not.toHaveBeenCalled();
});

it("carries the quest filter across champion pages", async () => {
  window.history.replaceState(null, "", "/champions?view=catalog&questGate=1&questId=example");
  await renderChampions("catalog");
  const next = new URL(destination().href);
  expect(next.searchParams.get("view")).toBe("personal");
  expect(next.searchParams.get("questGate")).toBe("1");
  expect(next.searchParams.get("questId")).toBe("example");
  await act(async () => destination().click());
  expect(router.push).toHaveBeenLastCalledWith(next.pathname + next.search, { scroll: true });
});

it.each([
  ["catalog", "All Relics", "My Relics", "/relics?view=personal"],
  ["personal", "My Relics", "All Relics", "/relics?view=catalog"],
] as const)("renders the current relics title and only the other page link for %s", async (view, title, destination, href) => {
  await act(async () => root.render(
    <CollectionScreen section="relics" view={view} profileId="one" signedIn canUsePersonal>
      <CollectionHeading />
    </CollectionScreen>,
  ));
  expect(document.querySelector("h1")?.textContent).toBe(title);
  const links = document.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Relic pages"] a');
  expect(links).toHaveLength(1);
  expect(links[0].textContent).toBe(destination);
  expect(links[0].getAttribute("href")).toBe(href);
  await act(async () => links[0].click());
  expect(router.push).toHaveBeenLastCalledWith(href, { scroll: false });
});
