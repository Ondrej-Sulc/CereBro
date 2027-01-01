import type { ImgHTMLAttributes } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { beforeEach, expect, it, vi } from "vitest";

const boundary = vi.hoisted(() => ({ auth: vi.fn(), player: vi.fn(), plan: vi.fn(), champions: vi.fn(), relics: vi.fn(), counts: { players: 120, alliances: 12, rosters: 12345, videos: 500 } }));
vi.mock("@/auth", () => ({ auth: boundary.auth }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: boundary.player }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findFirst: boundary.plan },
  player: { count: async () => boundary.counts.players }, alliance: { count: async () => boundary.counts.alliances },
  roster: { count: async () => boundary.counts.rosters }, warVideo: { count: async () => boundary.counts.videos },
  champion: { findMany: boundary.champions },
  gameRelic: { findMany: boundary.relics },
} }));
vi.mock("next/image", () => ({ default: (props: ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; priority?: boolean; unoptimized?: boolean }) => {
  const imageProps = { ...props };
  delete imageProps.fill;
  delete imageProps.priority;
  delete imageProps.unoptimized;
  return createElement("img", { alt: "", ...imageProps });
} }));
vi.mock("@/app/actions/auth", () => ({ signInAction: vi.fn() }));
vi.mock("@/components/PageBackground", () => ({ default: () => null }));
vi.mock("@/components/Header", () => ({ default: () => <header aria-label="Site header" /> }));
vi.mock("@/components/UserButton", () => ({ UserButton: () => null }));
vi.mock("@/components/layout/conditional-footer", () => ({ default: () => null }));
vi.mock("@/components/PostHogIdentity", () => ({ PostHogIdentity: () => null }));
vi.mock("@/lib/app-version", () => ({ getAppVersion: () => "test" }));

import Home, { metadata } from "./page";
import { MainLayout } from "@/components/layout/main-layout";

async function renderHome() {
  const application = await MainLayout({ children: await Home() });
  return new JSDOM(renderToStaticMarkup(application)).window.document;
}

beforeEach(() => {
  boundary.auth.mockResolvedValue(null);
  boundary.player.mockResolvedValue(null);
  boundary.plan.mockResolvedValue(null);
  Object.assign(boundary.counts, { players: 120, alliances: 12, rosters: 12345, videos: 500 });
  boundary.champions.mockResolvedValue([
    { gameId: "ghostrider_reyes", name: "Ghost Rider (Robbie Reyes)", slug: "ghost-rider-robbie-reyes", class: "MYSTIC", images: { hero: "https://storage.googleapis.com/champion-images/test/ghost-rider-hero.webp", p_128: "https://storage.googleapis.com/champion-images/test/ghost-rider.png" } },
    { gameId: "carina_white", name: "Carina Tivan", slug: "carina-tivan", class: "COSMIC", images: { hero: "https://storage.googleapis.com/champion-images/test/carina-hero.webp", p_128: "https://storage.googleapis.com/champion-images/test/carina.png" } },
    { gameId: "gwenom", name: "Gwenom", slug: "gwenom", class: "COSMIC", images: { hero: "https://storage.googleapis.com/champion-images/test/gwenom-hero.webp", p_128: "https://storage.googleapis.com/champion-images/test/gwenom.png" } },
  ]);
  boundary.relics.mockResolvedValue([
    { id: "relic_gambit_offense", name: "Gambit Battlecast", slug: "gambit-offense", type: "battlecast", portraitPath: "https://storage.googleapis.com/champion-images/test/gambit.png" },
    { id: "relic_statcast_hulkling_bprf", name: "Hulkling Statcast", slug: "statcast-hulkling-bprf", type: "statcast", portraitPath: "https://storage.googleapis.com/champion-images/test/hulkling.png" },
  ]);
});

it.each([
  { state: "guest", signedIn: false, player: null, canPlan: false },
  { state: "signed in without an alliance", signedIn: true, player: { allianceId: null, isBotAdmin: false }, canPlan: false },
  { state: "alliance member", signedIn: true, player: { allianceId: "alliance-1", isBotAdmin: false }, canPlan: true },
  { state: "bot admin", signedIn: true, player: { allianceId: null, isBotAdmin: true }, canPlan: true },
])("keeps war planning and Discord primary with a useful first action for $state", async ({ signedIn, player, canPlan }) => {
  boundary.auth.mockResolvedValue(signedIn ? { user: { id: "user-1" } } : null);
  boundary.player.mockResolvedValue(player ? { ...player, id: "player-1", permissions: [], isOfficer: false, alliance: null } : null);
  const document = await renderHome();
  const links = [...document.querySelectorAll<HTMLAnchorElement>("main a")];
  for (const destination of ["/champions?view=catalog", "/champions/ghost-rider-robbie-reyes", "/champions/carina-tivan", "/champions/gwenom", "/crystals", "/crystals/champions", "/crystals/champions?reward=ascension&rarity=7", "/relics?view=catalog"]) {
    const link = links.find(item => item.getAttribute("href") === destination);
    expect(link, destination).toBeDefined();
    expect(link!.textContent?.trim().length).toBeGreaterThan(5);
  }
  expect(document.querySelector('a[href="/champions"]')).toBeNull();
  expect(document.querySelector('a[href="/relics"]')).toBeNull();
  const sections = [...document.querySelectorAll("main > div > section")];
  const hero = sections[0];
  expect(hero.querySelector("h1")?.textContent).toMatch(/The Ultimate MCOC\s*Tactical Advantage/);
  expect(hero.textContent).toContain("See who’s waiting on your quest path and find a counter before you pick your team. Plan Alliance War on the map and send each player their assignments in Discord.");
  expect(hero.textContent).toContain("Free to use");
  expect(hero.querySelector("a")?.getAttribute("href")).toBe(canPlan ? "/planning" : "#setup");
  expect(hero.querySelector("a")?.textContent).toContain(canPlan ? "Open War Planner" : "Set up your alliance");
  const exploreAction = [...hero.querySelectorAll("a")].find(link => link.textContent?.trim() === "Explore game tools");
  expect(exploreAction?.getAttribute("href")).toBe("#explore");
  expect(hero.querySelector('a[href="#masteries"]')?.textContent?.trim()).toBe("Masteries");
  expect(document.querySelectorAll('#masteries a[href="/profile/masteries"]')).toHaveLength(1);
  expect(hero.querySelector('a[href^="https://discord.com/oauth2/authorize"]')).toBeNull();
  expect(document.body.textContent).toContain("Kit overview");
  expect(document.body.textContent).toContain("How to obtain");
  expect(document.body.textContent).toContain("Battlecasts");
  expect(document.body.textContent).toContain("Statcasts");
  expect(document.body.textContent).toContain("recorded category rates");
  expect(document.body.textContent).toContain("historical");
  expect(document.body.textContent).toContain("Champions tracked");
  expect([...hero.querySelectorAll("button")].some(button => button.textContent?.includes("Sign in with Discord"))).toBe(!signedIn);
});

it("places live community counters directly below the hero and preserves exact counts accessibly", async () => {
  Object.assign(boundary.counts, { players: 18765, alliances: 806, rosters: 1234567, videos: 11003 });
  const document = await renderHome();
  const sections = [...document.querySelectorAll("main > div > section")];
  expect(sections[1].getAttribute("aria-labelledby")).toBe("community-stats-title");
  expect(document.querySelectorAll("#community-stats-title")).toHaveLength(1);
  const counters = [...sections[1].querySelectorAll("dl > div")];
  expect(counters.map(counter => counter.querySelector("dt")?.textContent)).toEqual(["Players", "Alliances", "Champions tracked", "War videos"]);
  expect(counters.map(counter => counter.querySelector("dd")?.textContent)).toEqual(["18K+", "806", "1M+", "11K+"]);
  expect(counters.map(counter => counter.querySelector("dd")?.getAttribute("aria-label"))).toEqual(["18,765", "806", "1,234,567", "11,003"]);

  Object.assign(boundary.counts, { players: 0, alliances: 9999, rosters: 10000, videos: 999999 });
  const updated = await renderHome();
  expect([...updated.querySelectorAll('section[aria-labelledby="community-stats-title"] dd')].map(counter => counter.textContent)).toEqual(["0", "9,999", "10K+", "999K+"]);
});

it("offers the glossary and a choice of guides directly from the opening section", async () => {
  const document = await renderHome();
  const nav = document.querySelector('section[aria-labelledby="home-title"] nav');
  expect(nav?.querySelector('a[href="/glossary"]')?.textContent?.trim()).toBe("Effect Glossary");
  expect(nav?.querySelector('button[aria-haspopup="dialog"]')?.textContent?.trim()).toBe("Effect Guides");
});

it("keeps quests, masteries and alliance tools after the catalogs, with rewards inside Quest Explorer", async () => {
  const document = await renderHome();
  const tools = document.querySelector("#game-tools");
  expect(tools?.getAttribute("aria-labelledby")).toBe("game-tools-title");
  expect(document.querySelector("#explore")?.nextElementSibling?.id).toBe("game-tools");
  expect(tools?.nextElementSibling?.id).toBe("masteries");
  expect(document.querySelector("#masteries")?.nextElementSibling?.id).toBe("web-platform");
  expect([...document.querySelectorAll('section[aria-labelledby="home-title"] nav a[href^="#"]')].map(link => link.getAttribute("href")))
    .toEqual(["#game-tools", "#masteries", "#web-platform", "#setup"]);
  expect(tools?.querySelector('a[href="/quests"]')?.textContent).toContain("Explore quests");
  const rewards = [...document.querySelectorAll('main a[href="/rewards"]')];
  expect(rewards).toHaveLength(1);
  expect(rewards[0].textContent?.trim()).toBe("Find a reward");
  expect(rewards[0].closest("article")?.querySelector("h2")?.textContent).toBe("Quest Explorer");
  expect(tools!.textContent).toMatch(/Act 10.*Towers/);
  expect(document.querySelector('main a[href="/nodes"], main a[href="/assets"]')).toBeNull();
  expect(metadata.description).toMatch(/quest maps.*effects.*rewards/i);
});

it("introduces free mastery setups and subscriber screenshot imports with one link to the editor", async () => {
  const document = await renderHome();
  const section = document.querySelector('main section#masteries[aria-labelledby="masteries-title"]');
  expect(section?.querySelector("h2#masteries-title")?.textContent).toBe("Masteries");
  expect(section?.textContent).toMatch(/free/i);
  expect(section?.textContent).toMatch(/compare/i);
  expect(section?.textContent).toMatch(/active personal subscription/i);
  expect(section?.textContent).toMatch(/screenshot/i);
  expect(document.querySelectorAll('main a[href="/profile/masteries"]')).toHaveLength(1);
  expect(section?.querySelector('a[href="/profile/masteries"]')?.textContent?.trim().length).toBeGreaterThan(5);

  const preview = section?.querySelector('[role="group"][aria-label="Offense mastery preview"]');
  expect(preview?.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
  expect(preview?.querySelectorAll('button[aria-pressed="false"]')).toHaveLength(7);
});

it("uses functional headings and keeps the catalog usable when featured champions are unavailable", async () => {
  boundary.champions.mockResolvedValue([]);
  boundary.relics.mockResolvedValue([]);
  const document = await renderHome();
  expect(document.querySelector("#operations-title")?.textContent).toBe("War planning & Discord");
  expect(document.querySelector("#explore-title")?.textContent).toBe("Champions, crystals & relics");
  expect(document.querySelector("#setup-title")?.textContent).toBe("Alliance setup");
  expect(document.querySelector('#explore a[href="/champions?view=catalog"]')).not.toBeNull();
  expect(document.querySelectorAll('#explore a[href^="/champions/"]')).toHaveLength(0);
  expect(document.querySelectorAll('#explore img[src*="iron_man"]')).toHaveLength(0);
  expect(document.body.textContent).not.toContain("Get to know your next move");
  expect(document.querySelector("#explore")?.textContent).toContain("Kit overview");
  expect(document.querySelector('ul[aria-label="Champion page sections"] a')).toBeNull();
  expect(document.querySelector('#explore a[href="/relics?view=catalog"]')).not.toBeNull();
  expect(document.querySelectorAll('#explore a[href^="/relics/"]')).toHaveLength(0);
});

it("lets players search the glossary before the catalogs or start with a featured effect", async () => {
  const document = await renderHome();
  const card = document.querySelector("#explore article");
  expect(card?.querySelector("h2")?.textContent).toBe("Effect Glossary");
  const search = card!.querySelector<HTMLFormElement>('form[role="search"]')!;
  expect(search.method).toBe("get");
  expect(search.getAttribute("action")).toBe("/glossary#effects-results");
  const field = search.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(field.getAttribute("aria-label")).toMatch(/search effects/i);
  expect(search.querySelector('button[type="submit"]')?.getAttribute("aria-label")).toMatch(/search/i);
  field.value = "Armor Up";
  expect(new document.defaultView!.FormData(search).get("q")).toBe("Armor Up");
  expect(card?.querySelector('a[href="/glossary"]')?.textContent?.trim()).toBe("Browse all effects");
  const shortcuts = [...card!.querySelectorAll<HTMLAnchorElement>('ul[aria-label="Effect searches"] a')];
  expect(shortcuts.map(link => link.textContent?.trim())).toEqual(["Bleed", "Armor Up", "Regeneration"]);
  for (const link of shortcuts) {
    const destination = new URL(link.getAttribute("href")!, "https://cerebro-bot.com");
    expect(destination.pathname).toBe("/glossary");
    expect(destination.searchParams.get("q")).toBe(link.textContent?.trim());
    expect(destination.hash).toBe("#effects-results");
  }
});

it("pairs the glossary with guides for countering, inflicting and gaining effects", async () => {
  const document = await renderHome();
  const headings = [...document.querySelectorAll("#explore h2")].map(heading => heading.textContent);
  expect(headings.slice(0, 3)).toEqual(["Effect Glossary", "Effect Guides", "Champions, crystals & relics"]);
  const featured = document.querySelectorAll('#explore ul[aria-label="Featured guides"] a');
  expect(Array.from(featured, link => link.getAttribute("href"))).toEqual([
    "/glossary/guides/bleed", "/glossary/guides/abilities-shock", "/glossary/guides/abilities-regeneration",
  ]);
  for (const [index, title] of ["Counter Bleed", "Inflict Shock", "Gain Regeneration"].entries()) {
    const guide = featured[index];
    expect(guide.textContent).toContain(title);
    expect(guide.textContent).toMatch(/\d+ champions/);
    expect(guide.querySelectorAll("img[title]").length).toBeGreaterThan(0);
  }
});

it("links champion topics to the first featured champion's real tabs and shows both relic types", async () => {
  const document = await renderHome();
  const topicLinks = [...document.querySelectorAll<HTMLAnchorElement>('ul[aria-label="Ghost Rider (Robbie Reyes) detail sections"] a')];
  expect(topicLinks.map(link => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Kit overview", "/champions/ghost-rider-robbie-reyes?tab=overview"],
    ["Full abilities", "/champions/ghost-rider-robbie-reyes?tab=abilities"],
    ["Synergies", "/champions/ghost-rider-robbie-reyes?tab=synergies"],
    ["Stats & attacks", "/champions/ghost-rider-robbie-reyes?tab=stats"],
    ["How to obtain", "/champions/ghost-rider-robbie-reyes?tab=crystals"],
  ]);
  for (const link of topicLinks) expect(link.getAttribute("aria-label")).toContain("Ghost Rider (Robbie Reyes)");
  expect(document.querySelector('a[href="/relics/gambit-offense"]')?.textContent).toBe("Battlecast");
  expect(document.querySelector('a[href="/relics/statcast-hulkling-bprf"]')?.textContent).toBe("Statcast");
  expect(document.querySelector('a[href="/relics/gambit-offense"] img')?.getAttribute("src")).toContain("gambit.png");
  expect(document.querySelector('a[href="/relics/statcast-hulkling-bprf"] img')?.getAttribute("src")).toContain("hulkling.png");
  const card = [...document.querySelectorAll("#explore article")].find(article => article.querySelector("h3")?.textContent === "Champion pages");
  expect(card?.querySelectorAll("h3")).toHaveLength(1);
});

it("offers champion page lookup separately from acquisition sources", async () => {
  const document = await renderHome();
  const label = [...document.querySelectorAll("label")].find(item => item.textContent === "Search champion pages");
  const lookup = document.getElementById(label!.htmlFor);
  expect(lookup?.getAttribute("role")).toBe("combobox");
  expect(lookup?.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector('#explore a[href="/champions?view=catalog"]')).not.toBeNull();
  const acquisition = [...document.querySelectorAll("#explore article")].find(article => article.querySelector("h3")?.textContent === "How to get a champion");
  expect(acquisition?.querySelector('a[href="/crystals/champions"]')?.textContent?.trim()).toBe("Find sources");
  expect(acquisition?.querySelector('a[href="/crystals/champions?reward=ascension&rarity=7"]')).not.toBeNull();
});

it("retains planning, roster, bot, setup and supporter entry points and describes the full site in metadata", async () => {
  const document = await renderHome();
  for (const destination of ["/planning/quests", "/planning", "/war-videos", "/champions?view=personal", "/alliance/roster", "/commands", "/support"]) {
    expect(document.querySelector(`a[href="${destination}"]`), destination).not.toBeNull();
  }
  expect(document.querySelector("#discord-bot")).not.toBeNull();
  expect(document.querySelector("#setup")).not.toBeNull();
  expect(document.body.textContent).toContain("Join Community Discord");
  expect(document.body.textContent).toContain("Add to Your Server");
  expect(metadata.description).toMatch(/champion/i);
  expect(metadata.description).toMatch(/crystal/i);
  expect(metadata.description).toMatch(/relic/i);
  expect(document.body.textContent).toContain("AQ check-ins");
  expect(document.body.textContent).toContain("Check in your Alliance Quest progress");
  expect(document.querySelector('#setup a[href="/alliance/onboarding"]')).not.toBeNull();
  expect(document.querySelector('#setup a[href="/alliance"]')).not.toBeNull();
  expect(document.querySelector("#setup")?.textContent).toContain("Officers approve join requests");
  expect(document.querySelector("#setup")?.textContent).toContain("link its Discord server");
  expect(document.querySelectorAll("#faq details").length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toContain("within 24 hours");
});

it("prioritizes the active profile's briefing and keeps the planner, catalogs and masteries reachable", async () => {
  boundary.auth.mockResolvedValue({ user: { id: "user-1" } });
  boundary.player.mockResolvedValue({ id: "p", ingameName: "Sol", allianceId: "a", permissions: [] });
  boundary.plan.mockResolvedValueOnce({
    id: "active", alliance: { activeDefensePlan: null },
    briefings: [{ battlegroup: 2, publishedAt: new Date(), snapshot: {
      season: 64, warNumber: 7, tier: 1, enemy: null, mapType: "STANDARD", tasks: [], extras: [],
      fights: [{ id: "f", node: 4, nodeId: 104, attackerId: null, defenderId: null, notes: null, prefights: [] }],
    } }],
  });
  const document = await renderHome();
  expect(document.querySelector("main h1")?.textContent).toBe("My War");
  expect(document.querySelector('main a[href="/planning/active/my-war"]')?.textContent).toContain("View my 1 fight");
  expect(Array.from(document.querySelectorAll('nav[aria-label="Quick links"] a'), a => a.getAttribute("href")))
    .toEqual(["/champions?view=personal", "/war-videos", "/planning/quests", "/planning"]);
  expect(document.querySelector("#explore")).not.toBeNull();
  expect(document.querySelector('#explore a[href="/glossary"]')).not.toBeNull();
  expect(document.querySelector('#explore a[href="/glossary/guides/abilities-shock"]')).not.toBeNull();
  expect(document.querySelector('#masteries a[href="/profile/masteries"]')).not.toBeNull();
});

it("summarizes each champion's published attacks, prefights and extras on Home", async () => {
  boundary.auth.mockResolvedValue({ user: { id: "user-1" } });
  boundary.player.mockResolvedValue({ id: "p", ingameName: "Sol", allianceId: "a", permissions: [] });
  boundary.champions.mockResolvedValue([
    { id: 1, name: "Silk", class: "SCIENCE", images: {} },
    { id: 2, name: "Warlock", class: "TECH", images: {} },
    { id: 3, name: "Kushala", class: "MYSTIC", images: {} },
  ]);
  boundary.plan.mockResolvedValueOnce({
    id: "active", alliance: { activeDefensePlan: null },
    briefings: [{ battlegroup: 2, publishedAt: new Date(), snapshot: {
      season: 64, warNumber: 7, tier: 1, enemy: null, mapType: "STANDARD",
      tasks: [{ championId: 2, node: 7, target: "Nova" }], extras: [3],
      fights: [16, 25].map(node => ({ id: String(node), node, nodeId: node, attackerId: 1, defenderId: null, notes: null, prefights: [] })),
    } }],
  });
  const document = await renderHome();
  const champions = document.querySelectorAll('ul[aria-label="Assigned champions"] li');
  expect(Array.from(champions, c => c.querySelector("small")?.textContent)).toEqual(["Nodes 16, 25", "Prefight 7", "Extra"]);
  expect(document.querySelector('main a[href="/planning/active/my-war"]')?.textContent).toContain("View my 2 fights");
});

it("uses the application's single main landmark for all homepage content", async () => {
  const document = await renderHome();
  expect(document.querySelectorAll("main")).toHaveLength(1);
  expect(document.querySelector("main main")).toBeNull();
  const main = document.querySelector("main");
  expect(document.querySelector("#home-title")?.closest("main")).toBe(main);
  expect(document.querySelector("#explore")?.closest("main")).toBe(main);
  expect(document.querySelector("#setup")?.closest("main")).toBe(main);
  expect(document.querySelector("#faq")?.closest("main")).toBe(main);
});

it("distinguishes officer setup from member joining while retaining both officer entry paths", async () => {
  const document = await renderHome();
  const cards = [...document.querySelectorAll("#setup article")];
  const officers = cards.find(card => card.querySelector("h3")?.textContent === "For officers");
  const members = cards.find(card => card.querySelector("h3")?.textContent === "For members");
  expect(officers?.querySelector('a[href^="https://discord.com/oauth2/authorize"]')).not.toBeNull();
  expect(officers?.querySelector('a[href="/alliance/onboarding"]')).not.toBeNull();
  expect(officers?.textContent).toContain("configure roles and channels");
  expect(members?.querySelector('a[href="/alliance/onboarding"]')?.textContent).toContain("Request to join");
  expect(members?.textContent).toContain("role sync");
  expect(members?.textContent).toContain("Officers approve join requests");
  expect(members?.querySelector('a[href^="https://discord.com/oauth2/authorize"]')).toBeNull();
  expect(document.querySelector("#setup")?.textContent).toContain("link its Discord server");
});
