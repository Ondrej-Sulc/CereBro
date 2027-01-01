// @vitest-environment jsdom

import { act, forwardRef, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Header from "./Header";
import { UserMenu } from "./UserMenu";
import { UserButton } from "./UserButton";
import type { Session } from "next-auth";

const { push, signInAction, signOutAction, auth } = vi.hoisted(() => ({
  push: vi.fn(),
  signInAction: vi.fn(),
  signOutAction: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/app/actions/auth", () => ({ signInAction, signOutAction }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: forwardRef<
    HTMLAnchorElement,
    ComponentProps<"a"> & { prefetch?: boolean }
  >(function Link({ prefetch: _prefetch, onClick, ...props }, ref) {
    void _prefetch;
    return (
      <a
        {...props}
        ref={ref}
        onClick={(event) => {
          onClick?.(event);
          event.preventDefault();
        }}
      />
    );
  }),
}));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () =>
      useSyncExternalStore(
        (listener) => {
          window.addEventListener("popstate", listener);
          return () => window.removeEventListener("popstate", listener);
        },
        () => window.location.pathname,
        () => "/",
      ),
    useRouter: () => ({ push }),
  };
});

let root: Root;
let media: EventTarget;
const member: Session["user"] = {
  id: "discord-user",
  name: "Summoner",
  image: null,
  isBotAdmin: false,
  permissions: [],
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("PointerEvent", MouseEvent);
  media = new EventTarget();
  vi.stubGlobal("matchMedia", () => Object.assign(media, { matches: false }));
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  document.body.innerHTML = '<div id="root"></div>';
  document.body.style.cssText = "";
  document.cookie = "cerebro-champions-view=; Max-Age=0; Path=/";
  document.cookie = "cerebro-relics-view=; Max-Age=0; Path=/";
  window.history.replaceState(null, "", "/champions");
  root = createRoot(document.getElementById("root")!);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function render({
  user,
  alliance = false,
  profile = false,
}: { user?: Session["user"]; alliance?: boolean; profile?: boolean } = {}) {
  await act(async () =>
    root.render(
      <Header
        userButton={<UserMenu user={user} />}
        isInAlliance={alliance}
        hasPlayerProfile={profile}
      />,
    ),
  );
}
function button(label: string) {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find(
    (el) => (el.getAttribute("aria-label") || el.textContent?.trim()) === label,
  );
  expect(found, label).toBeDefined();
  return found!;
}
async function open(label: string) {
  const trigger = button(label);
  await act(async () => trigger.focus());
  await act(async () => {
    trigger.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        ctrlKey: false,
      }),
    );
    trigger.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0 }),
    );
    trigger.click();
  });
  // Radix outside-pointer handling arms after mount.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
  });
  return trigger;
}
async function key(
  key: string,
  target: Element = document.activeElement!,
  shiftKey = false,
) {
  await act(async () =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }),
    ),
  );
}
async function route(path: string) {
  await act(async () => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}
const hrefs = (parent: ParentNode = document) =>
  [...parent.querySelectorAll<HTMLAnchorElement>("a")].map((el) =>
    el.getAttribute("href"),
  );
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const allianceSections = [
  {
    label: "Alliance",
    links: [["Overview", "/alliance"], ["Roster", "/alliance/roster"]],
  },
  {
    label: "Alliance Wars",
    links: [
      ["Attack Planning", "/planning"],
      ["Defense Planning", "/planning/defense"],
      ["Season Stats", "/analysis/season-overview"],
    ],
  },
];
const labeledLinks = (parent: ParentNode) =>
  [...parent.querySelectorAll("a")].map((el) => [el.textContent, el.getAttribute("href")]);

it("keeps Champions first and Alliance second and leaves direct-only pages out of the menu", async () => {
  await render();
  await open("Menu");
  const links = hrefs(dialog());
  expect(links).toEqual([
    "/champions",
    "/alliance/onboarding",
    "/crystals",
    "/relics",
    "/planning/quests",
    "/quests",
    "/glossary",
    "/effect-guides",
    "/war-videos",
    "https://discord.gg/eRv7fkMHmU",
    "/support",
    "/about",
    "/search",
  ]);
  const discord = dialog().querySelector('[href^="https://"]')!;
  expect(discord.getAttribute("target")).toBe("_blank");
  expect(discord.getAttribute("rel")).toContain("noopener");
  expect(hrefs(dialog())).not.toContain("/admin");
  expect(hrefs(dialog().querySelector('[aria-label="Explore"]')!)).toEqual([
    "/crystals", "/relics", "/planning/quests", "/quests", "/glossary", "/effect-guides",
  ]);
});

it.each([false, true])(
  "groups desktop alliance routes for alliance=%s",
  async (alliance) => {
    await render({ user: member, alliance, profile: true });
    expect([...document.querySelector('nav[aria-label="Primary"]')!.children].map(child => child.textContent)).toEqual(["Champions", "Alliance", "Explore", "More"]);
    await open("Alliance");
    expect(button("Alliance").id).toBe("site-header-alliance-trigger");
    expect(document.querySelector('[role="menu"]')?.getAttribute("aria-labelledby")).toBe(button("Alliance").id);
    const menu = document.querySelector('[role="menu"]')!;
    if (alliance) {
      expect([...menu.querySelectorAll('[role="group"]')].map((group) => ({
        label: document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent,
        links: labeledLinks(group),
      }))).toEqual(allianceSections);
    } else {
      expect(hrefs(menu)).toEqual(["/alliance/onboarding"]);
    }
    await key("Escape");
    await vi.waitFor(() => expect(document.activeElement).toBe(button("Alliance")));
    await open("More");
    expect(document.querySelector('[role="menu"]')?.getAttribute("aria-labelledby")).toBe(button("More").id);
    expect(hrefs(document.querySelector('[role="menu"]')!)).toEqual([
      "/war-videos",
      "https://discord.gg/eRv7fkMHmU",
      "/support",
      "/about",
    ]);
  },
);

it("groups the same alliance destinations in the mobile panel", async () => {
  await render({ user: member, alliance: true, profile: true });
  await open("Menu");
  expect(hrefs(dialog())).toEqual([
    "/champions",
    ...allianceSections.flatMap(({ links }) => links.map(([, href]) => href)),
    "/crystals",
    "/relics",
    "/planning/quests",
    "/quests",
    "/glossary",
    "/effect-guides",
    "/war-videos",
    "https://discord.gg/eRv7fkMHmU",
    "/support",
    "/about",
    "/search",
  ]);
  for (const { label, links } of allianceSections) {
    const section = dialog().querySelector(`section[aria-label="${label}"]`)!;
    expect(section.querySelector("h2")?.textContent).toBe(label);
    expect(labeledLinks(section)).toEqual(links);
  }
  expect(hrefs(dialog())).not.toContain("/alliance/onboarding");
});

it.each([
  ["/planning/cuid-war-id", "Alliance"],
  ["/planning/defense/plan-id", "Alliance"],
  ["/alliance", "Alliance"],
  ["/alliance/roster", "Alliance"],
  ["/analysis/season-overview", "Alliance"],
  ["/planning/quests/shared/plan-id", "Explore"],
  ["/relics", "Explore"],
  ["/relics/black-panther", "Explore"],
  ["/profile/relics", "Explore"],
  ["/war-videos/video-id", "More"],
] as const)("highlights only the owning desktop group for members at %s", async (path, current) => {
  await route(path);
  await render({ user: member, alliance: true, profile: true });
  for (const label of ["Alliance", "Explore", "More"]) {
    expect(button(label).hasAttribute("data-active")).toBe(label === current);
  }
});

describe("remembered collection intent", () => {
  it.each([
    ["champions", "personal", true, "personal"],
    ["champions", "catalog", true, "catalog"],
    ["relics", "personal", true, "personal"],
    ["relics", "catalog", true, "catalog"],
    ["champions", "personal", false, "catalog"],
    ["relics", "personal", false, "catalog"],
    ["champions", "", true, "personal"],
  ] as const)(
    "%s remembers %s with profile=%s",
    async (section, remembered, profile, expected) => {
      if (remembered)
        document.cookie = `cerebro-${section}-view=${remembered}; Path=/`;
      await render({ profile });
      if (section === "relics") await open("Explore");
      const link = document.querySelector<HTMLAnchorElement>(
        `${section === "relics" ? '[role="menu"]' : 'nav[aria-label="Primary"]'} a[href="/${section}"]`,
      )!;
      await act(async () => link.click());
      expect(push).toHaveBeenLastCalledWith(`/${section}?view=${expected}`);
      expect(document.querySelector('[role="menu"]')).toBeNull();
      await open("Menu");
      await act(async () =>
        dialog()
          .querySelector<HTMLAnchorElement>(`a[href="/${section}"]`)!
          .click(),
      );
      expect(push).toHaveBeenLastCalledWith(`/${section}?view=${expected}`);
      expect(dialog()).toBeNull();
      expect(document.body.style.overflow).not.toBe("hidden");
    },
  );
  it("keeps modified collection links native", async () => {
    await render({ profile: true });
    await act(async () =>
      document
        .querySelector('a[href="/champions"]')!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, ctrlKey: true }),
        ),
    );
    expect(push).not.toHaveBeenCalled();
  });
});

it.each([
  ["/champions/abomination", "/champions"],
  ["/profile/roster", "/champions"],
  ["/profile/relics", "/relics"],
  ["/crystals/exact-opening", "/crystals"],
  ["/glossary", "/glossary"],
  ["/glossary/706", "/glossary"],
  ["/effect-guides", "/effect-guides"],
  ["/glossary/guides/abilities-shock", "/effect-guides"],
  ["/quests", "/quests"],
  ["/quests/towers/class_skill", "/quests"],
  ["/planning/quests/shared/plan-id", "/planning/quests"],
  ["/planning/defense/plan-id", "/planning/defense"],
  ["/planning/cuid-war-id", "/planning"],
  ["/alliance/roster", "/alliance/roster"],
  ["/analysis/season-overview", "/analysis/season-overview"],
] as const)(
  "marks only the current panel destination at %s",
  async (path, current) => {
    await route(path);
    await render({ user: member, alliance: true, profile: true });
    await open("Menu");
    expect(
      [...dialog().querySelectorAll('a[aria-current="page"]')].map((el) =>
        el.getAttribute("href"),
      ),
    ).toEqual([current]);
  },
);

it.each([
  ["/crystals", "/crystals", "Crystals", true],
  ["/crystals/exact-opening", "/crystals", "Crystals", true],
  ["/crystals-other", "/crystals", "Crystals", false],
  ["/planning/quests", "/planning/quests", "Quest Planner", true],
  ["/planning/quests/shared/plan-id", "/planning/quests", "Quest Planner", true],
  ["/planning/quests-other", "/planning/quests", "Quest Planner", false],
  ["/glossary", "/glossary", "Effect glossary", true],
  ["/glossary/706", "/glossary", "Effect glossary", true],
  ["/glossary-other", "/glossary", "Effect glossary", false],
  ["/effect-guides", "/effect-guides", "Effect guides", true],
  ["/glossary/guides/bleed", "/effect-guides", "Effect guides", true],
  ["/effect-guides-other", "/effect-guides", "Effect guides", false],
  ["/quests", "/quests", "Quest explorer", true],
  ["/quests/towers/class_skill", "/quests", "Quest explorer", true],
  ["/quests-other", "/quests", "Quest explorer", false],
] as const)(
  "groups discovery in Explore and marks its exact route family at %s",
  async (path, href, label, current) => {
    await route(path);
    await render();
    const primary = document.querySelector('nav[aria-label="Primary"]')!;
    expect(hrefs(primary)).toEqual(["/champions"]);
    expect(button("Explore").hasAttribute("data-active")).toBe(current);
    expect(button("More").hasAttribute("data-active")).toBe(false);
    await open("Explore");
    expect(hrefs(document.querySelector('[role="menu"]')!)).toEqual(["/crystals", "/relics", "/planning/quests", "/quests", "/glossary", "/effect-guides"]);
    const link = document.querySelector<HTMLAnchorElement>(`[role="menu"] a[href="${href}"]`)!;
    expect(link?.textContent).toBe(label);
    expect(link.getAttribute("aria-current")).toBe(current ? "page" : null);
    expect(link.hasAttribute("target")).toBe(false);
    await act(async () => link.click());
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(push).not.toHaveBeenCalled(); // ordinary public links never redirect to a personal view
    await open("Menu");
    const panel = dialog();
    expect(hrefs(panel.querySelector('[aria-label="Explore"]')!)).toEqual(["/crystals", "/relics", "/planning/quests", "/quests", "/glossary", "/effect-guides"]);
    await act(async () => panel.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!.click());
    expect(dialog()).toBeNull();
    expect(signInAction).not.toHaveBeenCalled();
  },
);

it("labels Account and Menu in one top row, with no mobile catalog strip or prototype controls", async () => {
  await render();
  expect(button("Account").closest("header")).not.toBeNull();
  expect(button("Menu").closest("header")).not.toBeNull();
  expect(document.querySelectorAll("header nav")).toHaveLength(1); // desktop only, hidden by CSS below 1024
  expect(document.body.textContent).not.toMatch(
    /Prototype|variant|preview player/i,
  );
  for (const file of ["Header.tsx", "UserMenu.tsx", "header-overlay.tsx"]) {
    expect(
      readFileSync(resolve("web/src/components", file), "utf8"),
    ).not.toMatch(
      /header-prototype|useSearchParams|variant=|AccountPreview|HeaderPrototype/,
    );
  }
  const css = readFileSync(
    resolve("web/src/components/header.module.css"),
    "utf8",
  );
  expect(css).toMatch(/@media \(max-width: 1023px\)/);
  expect(css).toContain(".desktopNav, .search { display: none; }");
});

it("locks body scroll, traps keyboard focus, dismisses with Escape and restores Menu focus", async () => {
  await render();
  const trigger = await open("Menu");
  expect(document.body.hasAttribute("data-scroll-locked")).toBe(true);
  expect(dialog().contains(document.activeElement)).toBe(true);
  const focusable = [...dialog().querySelectorAll<HTMLElement>("a,button")];
  await act(async () => focusable.at(-1)!.focus());
  await key("Tab");
  expect(document.activeElement).toBe(focusable[0]);
  await key("Tab", focusable[0], true);
  expect(document.activeElement).toBe(focusable.at(-1));
  await key("Escape");
  expect(dialog()).toBeNull();
  expect(document.body.style.overflow).not.toBe("hidden");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(document.activeElement).toBe(trigger);
});

it("dismisses on outside pointer and restores focus", async () => {
  await render();
  const trigger = await open("Menu");
  const overlay = document.querySelector<HTMLElement>(
    '[data-state="open"][aria-hidden="true"]',
  )!;
  expect(overlay).not.toBeNull();
  await act(async () =>
    overlay.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
    ),
  );
  expect(dialog()).toBeNull();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(document.activeElement).toBe(trigger);
});

it("closes on route changes, same-route selections and breakpoint changes", async () => {
  await render();
  await open("Menu");
  await route("/relics");
  expect(dialog()).toBeNull();
  await open("Account");
  await route("/relics?view=catalog");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await open("Menu");
  await act(async () => media.dispatchEvent(new Event("change")));
  expect(dialog()).toBeNull();
  expect(document.body.style.overflow).not.toBe("hidden");
});

it("switches from account to navigation without competing surfaces or stale scroll locks", async () => {
  await render({ user: member });
  await open("Account");
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await open("Menu");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(dialog()).not.toBeNull();
  await key("Escape");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(document.body.style.overflow).not.toBe("hidden");
  await open("Account");
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  expect(document.body.style.overflow).not.toBe("hidden");
  await key("Escape");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(document.activeElement).toBe(button("Account"));
});

it.each([
  [undefined, false],
  [member, false],
  [{ ...member, isBotAdmin: true }, true],
  [{ ...member, permissions: ["MANAGE_CHAMPIONS"] }, true],
] as const)(
  "uses actual account props and preserves conditional administration",
  async (user, admin) => {
    await render({ user: user as Session["user"] | undefined });
    await open("Account");
    const menu = document.querySelector('[role="menu"]')!;
    expect(hrefs(menu).includes("/admin")).toBe(admin);
    expect(hrefs(menu).includes("/profile")).toBe(!!user);
    expect(menu.textContent?.includes("Sign in with Discord")).toBe(!user);
    expect(menu.textContent?.includes("Sign Out")).toBe(!!user);
    if (user) {
      const signOut = [
        ...menu.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ].find((el) => el.textContent === "Sign Out")!;
      await act(async () => signOut.click());
      expect(signOutAction).toHaveBeenCalledOnce();
    } else {
      await act(async () =>
        menu.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(),
      );
      expect(signInAction).toHaveBeenCalledOnce();
    }
  },
);

it("derives the server account slot from auth, including the guest case", async () => {
  auth.mockResolvedValueOnce(null);
  expect((await UserButton()).props.user).toBeUndefined();
  auth.mockResolvedValueOnce({ user: member });
  expect((await UserButton()).props.user).toBe(member);
});
