// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { abilityGuides, guides, guideForEffect, guideProps } from "@/lib/data/effect-guides";
import { resolveEffectIcon } from "@/lib/effect-icons";
import { guideChampionLabel } from "@/lib/effect-guide-ui";
import { EffectGuide } from "./effect-guide";

vi.mock("next/link", () => ({
  default: (props: React.ComponentProps<"a">) =>
    <a aria-label={props["aria-label"]} href={props.href} onClick={props.onClick} aria-current={props["aria-current"]}>{props.children}</a>,
}));

afterEach(() => vi.unstubAllGlobals());

const inflicts = abilityGuides.filter(g => g.direction === "INFLICT");
const gains = abilityGuides.filter(g => g.direction === "GAIN");

function viewport(initialWidth: number) {
  let width = initialWidth;
  const changes = new EventTarget();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width >= Number(query.match(/min-width:\s*(\d+)px/)?.[1]),
    addEventListener: changes.addEventListener.bind(changes),
    removeEventListener: changes.removeEventListener.bind(changes),
  }));
  return (next: number) => {
    width = next;
    changes.dispatchEvent(new Event("change"));
  };
}

it("links both sets of sources when a champion has immunity and resistance to the same effect", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1440);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Incinerate")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const breakdown = el.querySelector('[aria-live="polite"]')!;
    expect(breakdown.querySelector('a[href$="group=IMMUNITY"] b')?.textContent).toBe("46");
    expect(breakdown.querySelector('a[href$="group=RESISTANCE"] b')?.textContent).toBe("11");
    expect(el.textContent).toContain("One champion has both.");
    const select = (name: string) => act(async () => {
      el.querySelector<HTMLButtonElement>(`figure button[aria-label^="${name} ·"]`)!.click();
    });
    const links = () => [...el.querySelectorAll("#guide-champion a")];
    await select("Colossus");
    expect(links().map(a => a.textContent?.trim())).toEqual(["Immunity sources", "Resistance sources"]);
    expect(links().map(a => a.getAttribute("href"))).toEqual(["IMMUNITY", "RESISTANCE"].map(group =>
      `/glossary/${guide.id}?group=${group}&q=Colossus&exact=1`));
    await select("Red Hulk");
    expect(links()).toHaveLength(1);
    expect(links()[0].textContent?.trim()).toBe("Sources and rarities");
    expect(links()[0].getAttribute("href")).toBe(`/glossary/${guide.id}?group=RESISTANCE&q=Red%20Hulk&exact=1`);
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("preserves attack windows and scaling when a fixed resistance would be misleading", () => {
  const entries = guideForEffect("Degeneration")!.entries;
  const daredevil = entries.find(e => e.name.startsWith("Daredevil (Hell"))!;
  expect(guideChampionLabel(daredevil.name)).toBe("Daredevil (Hell's Kitchen)");
  expect(daredevil.conditions).toContainEqual(expect.objectContaining({
    amount: "See kit",
    detail: expect.stringMatching(/each attack.*0\.2 seconds.*Signature level/i),
  }));
  const moondragon = entries.find(e => e.name === "Moondragon")!;
  expect(moondragon.conditions).toContainEqual(expect.objectContaining({
    amount: "See kit",
    detail: expect.stringMatching(/30%.*80%.*champion effects only/i),
  }));
});

it("keeps the active guide and poster together when resizing between the picker, sidebar and inline details", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const resize = viewport(390);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Bleed")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const menu = () => el.querySelector('nav[aria-label="Effect guides"]');
    const galan = el.querySelector<HTMLButtonElement>('figure button[aria-label^="Galan ·"]')!;
    expect(menu()).toBeNull();
    await act(async () => resize(1100));
    expect(el.querySelector("details")).toBeNull();
    expect(menu()?.querySelectorAll("a")).toHaveLength(guides.length);
    expect(menu()?.querySelector("[aria-current]")?.getAttribute("href")).toBe("/glossary/guides/bleed");
    expect(galan.getAttribute("aria-haspopup")).toBe("dialog");
    await act(async () => resize(1920));
    await act(async () => el.querySelector<HTMLButtonElement>('figure button[aria-label^="Omega Red ·"]')!.click());
    const reduction = el.querySelector("#guide-champion [data-effect-facts]");
    expect(reduction?.querySelector("dd")?.textContent).toBe("90%");
    expect(reduction?.querySelector("dt")?.textContent).toBe("damage reduction");
    await act(async () => galan.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelectorAll('figure [aria-current]')).toHaveLength(1);
    expect(galan.getAttribute("aria-current")).toBe("true");
    const panel = document.getElementById(galan.getAttribute("aria-controls")!)!;
    expect(panel.querySelector("h2")?.textContent).toBe("Galan");
    expect(panel.querySelectorAll("section img")).toHaveLength(5);
    expect(panel.querySelector("a")?.getAttribute("href")).toBe("/glossary/" + guide.id + "?group=IMMUNITY&q=Galan&exact=1");
    await act(async () => resize(390));
    expect(menu()).toBeNull();
    expect(document.querySelector('aside, [role="dialog"]')).toBeNull();
    await act(async () => galan.click());
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe("Galan");
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("keeps the poster, details and focus together when stepping through champions on a phone", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(390);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Bleed")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const portrait = el.querySelector<HTMLButtonElement>('figure button[aria-label^="Galan ·"]')!;
    await act(async () => portrait.click());
    const sheet = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const rail = sheet.querySelector<HTMLElement>('nav[aria-label="Guide champions"]')!;
    const current = () => rail.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
    const key = async (key: string) => act(async () => {
      current().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    expect(current().getAttribute("aria-label")).toBe("Show Galan");
    expect(rail.querySelectorAll("img")).toHaveLength(0);
    expect(rail.querySelectorAll('button[aria-pressed][tabindex="0"]')).toHaveLength(1);
    await key("End");
    expect(document.activeElement).toBe(current());
    expect(sheet.querySelector("h2")?.textContent).toBe(guide.entries.at(-1)?.name);
    await key("ArrowRight");
    expect(document.activeElement).toBe(current());
    expect(sheet.querySelector("h2")?.textContent).toBe(guide.entries[0].name);
    expect(sheet.querySelector("a")?.getAttribute("href")).toContain("q=" + encodeURIComponent(guide.entries[0].name));
    await act(async () => rail.querySelector<HTMLButtonElement>('[aria-label="Previous champion"]')!.click());
    expect(sheet.querySelector("h2")?.textContent).toBe(guide.entries.at(-1)?.name);
    await act(async () => rail.querySelector<HTMLButtonElement>('[aria-label="Next champion"]')!.click());
    expect(sheet.querySelector("h2")?.textContent).toBe(guide.entries[0].name);
    await act(async () => sheet.querySelector<HTMLButtonElement>('[aria-label="Close champion details"]')!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("follows a form highlight in the desktop panel and keeps the selected champion when the form matches", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1920);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Shock", "abilities")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const instant = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find(b => b.textContent === "Instant")!;
    await act(async () => instant.click());
    expect(el.querySelector('figure [aria-current]')?.getAttribute("aria-label")).toContain("Instant");
    await act(async () => el.querySelector<HTMLButtonElement>('figure button[aria-label^="Spider-Woman"]')!.click());
    expect(el.querySelectorAll("aside li")).toHaveLength(4);
    const choices = () => el.querySelectorAll('aside nav button[aria-pressed]');
    expect(choices()).toHaveLength(guide.entries.filter(e => e.conditions.some(c => c.form === "Instant")).length);
    expect(el.querySelector('aside nav button[aria-pressed="true"]')?.getAttribute('aria-label')).toContain("Spider-Woman");
    await act(async () => instant.click());
    expect(el.querySelector("aside h2")?.textContent).toBe("Spider-Woman (Jessica Drew)");
    expect(choices()).toHaveLength(guide.entries.length);
    expect(el.querySelectorAll('figure button[data-dim="true"]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
  }
});

it.each([["counters", guides], ["inflicts", inflicts], ["gains", gains]] as const)(
  "orders %s by champion count, with alphabetical ties", (_, collection) => {
    const { index } = guideProps(collection[0]);
    expect(new Set(index.map(row => row.slug))).toEqual(new Set(collection.map(g => g.slug)));
    for (const [i, row] of index.entries()) {
      expect(row.count).toBe(collection.find(g => g.slug === row.slug)!.entries.length);
      if (!i) continue;
      const previous = index[i - 1];
      expect(previous.count).toBeGreaterThanOrEqual(row.count);
      if (previous.count === row.count) expect(previous.effect.localeCompare(row.effect, "en")).toBeLessThan(0);
    }
  },
);

it("keeps ability posters, trigger details and synergy options separate from counters", () => {
  const slugs = [...guides, ...abilityGuides].map(g => g.slug);
  expect(new Set(slugs).size).toBe(slugs.length);
  for (const g of abilityGuides) {
    const { portraits, titles } = guideProps(g);
    expect(resolveEffectIcon({ name: g.effect, iconUrl: g.iconUrl }).source).not.toBe("generic");
    expect(new Set(g.entries.map(e => e.name)).size).toBe(g.entries.length);
    for (const e of g.entries) {
      expect(portraits[e.name]).toBeTruthy();
      const [x,y,w,h] = e.rect;
      expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= 1080 && y+h <= 1920).toBe(true);
      for (const c of e.conditions) {
        expect(c.group).toBe(e.conditions[0].group);
        expect(titles[c.group]).toBe(c.needs.length ? "With a synergy" : "In their kit");
        expect(c.detail).not.toMatch(/\{\d+\}/);
        for (const set of c.needs) {
          expect(set.length).toBeGreaterThan(0);
          expect(set).not.toContain(e.name);
          expect(set.every(n => portraits[n])).toBe(true);
        }
      }
    }
  }
  expect(guideForEffect("Regeneration", "abilities")?.direction).toBe("GAIN");
  const bleed = guideForEffect("Bleed", "abilities")!;
  expect(bleed.direction).toBe("INFLICT");
  expect(bleed.entries.map(e => e.name)).not.toContain("Mister Sinister");
  expect(bleed.entries.find(e => e.name === "Night Thrasher")?.conditions.map(c => c.needs))
    .toEqual([[["Moon Knight", "Punisher"]], [["Guillotine"]]]);
});

it("keeps unsupported triggers out of Stun and preserves all required Victorious teammates", () => {
  const stun = guideForEffect("Stun", "abilities")!;
  expect(stun.direction).toBe("INFLICT");
  expect(stun.entries.some(e => e.name === "Hulk")).toBe(true);
  expect(stun.entries.some(e => e.conditions.some(c => /legacy scope/i.test(c.detail)))).toBe(false);
  expect(guideProps(guideForEffect("Stun")!).modes.Inflicts).toBe(stun.slug);
  for (const [effect, name] of [
    ["Wither", "Invisible Woman"], ["Spectre", "Thing"],
    ["Tracking", "Mister Fantastic"], ["Halt", "Mister Fantastic"],
  ]) {
    const guide = guideForEffect(effect, "abilities")!;
    const champion = guide.entries.find(e => e.name === name + " (Victorious)")!;
    const allies = ["Human Torch", "Invisible Woman", "Mister Fantastic", "Thing"].filter(n => n !== name);
    expect(champion.conditions[0].needs).toEqual(allies.map(n => [n + " (Victorious)"]));
  }
});

it("shows a single form without a redundant filter and keeps the three required partners separate", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Spectre", "abilities")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    expect(el.querySelector('[aria-label="Highlight champions by effect form"]')).toBeNull();
    expect(el.textContent).toContain("Debuff");
    await act(async () => el.querySelector<HTMLButtonElement>('figure button[aria-label^="Thing (Victorious)"]')!.click());
    const details = document.querySelector('[role="dialog"]')!;
    expect(details.textContent?.match(/Required teammate/g)).toHaveLength(3);
    expect(details.textContent).not.toContain("Choose one");
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("keeps explicit forms, mixed kits and unrelated instant effects distinct", () => {
  const forms = (effect: string, name: string) => new Set(guideForEffect(effect, "abilities")!
    .entries.find(e => e.name === name)!.conditions.map(c => c.form));
  expect(forms("Shock", "Spider-Woman (Jessica Drew)")).toEqual(new Set(["Instant"]));
  expect(forms("Shock", "Storm (Pyramid X)")).toContain("Debuff");
  expect(forms("Shock", "Storm (Pyramid X)")).toContain("Passive");
  expect(forms("Bleed", "Blade")).not.toContain("Instant");
  expect(forms("Bleed", "Apocalypse")).toContain("");
});

it("highlights forms and groups repeated triggers without losing special attacks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Shock", "abilities")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    const instant = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find(b => b.textContent === "Instant")!;
    await act(async () => instant.click());
    const spider = el.querySelector<HTMLButtonElement>('figure button[aria-label^="Spider-Woman"]')!;
    expect(instant.getAttribute("aria-pressed")).toBe("true");
    expect(spider.dataset.dim).not.toBe("true");
    expect(spider.getAttribute("aria-label")).toContain("Instant");
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain("highlighted");
    expect(el.querySelector('figure button[aria-label^="Arcade"]')?.getAttribute("data-dim")).toBe("true");
    expect(el.querySelector('a[href$="group=ABILITY&direction=INFLICT"]')?.textContent).toContain("Glossary");
    await act(async () => spider.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent?.match(/In their kit/g)).toHaveLength(1);
    expect(dialog.querySelectorAll("section")).toHaveLength(1);
    expect(dialog.querySelector("h3")?.textContent).toContain("Instant");
    expect(dialog.querySelectorAll("li")).toHaveLength(4);
    expect([...dialog.querySelectorAll("li strong")].map(e => e.textContent)).toEqual(["SP1", "SP1", "SP3"]);
    await act(async () => dialog.querySelector<HTMLButtonElement>('button[aria-label="Close champion details"]')!.click());
    await act(async () => instant.click());
    expect(el.querySelectorAll('figure button[data-dim="true"]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("distinguishes teammate-only Gains from built-in triggers and alternate partners", () => {
  const sense = guideForEffect("True Sense", "abilities")!;
  expect(sense?.direction).toBe("GAIN");
  expect(sense.entries.filter(e => e.conditions[0].needs.length).map(e => e.name)).toEqual(["Silver Surfer"]);
  expect(sense.entries.find(e => e.name === "Silver Surfer")?.conditions).toEqual([
    expect.objectContaining({ form: "Buff", needs: [["Galan"]], detail: expect.stringMatching(/Herald.*SP1/) }),
  ]);
  const pursuit = guideForEffect("Pursuit", "abilities")!;
  expect(pursuit.entries.find(e => e.name === "Lizard")?.conditions[0].needs)
    .toEqual([["Doctor Octopus", "Electro", "Kraven", "Mysterio", "Sandman"]]);
  const grit = guideForEffect("Grit", "abilities")!;
  expect(grit.entries.find(e => e.name === "She-Hulk (Deathless)")?.conditions[0].needs).toEqual([
    ["Thanos (Deathless)"], ["Guillotine (Deathless)"], ["King Groot (Deathless)"], ["Vision (Deathless)"],
  ]);
});

it("keeps all three True Focus triggers for Cyclops and the Skill Doombot passive", () => {
  const focus = guideForEffect("True Focus", "abilities")!;
  expect(focus?.direction).toBe("GAIN");
  expect(focus.entries.every(e => e.conditions.every(c => !c.needs.length))).toBe(true);
  const cyclops = focus.entries.find(e => e.name === "Cyclops (Blue Team)")!;
  expect(cyclops.conditions.map(c => c.form)).toEqual(["Buff", "Buff", "Buff"]);
  expect(cyclops.conditions.map(c => c.detail)).toEqual(expect.arrayContaining([
    expect.stringMatching(/non-Tech/), expect.stringMatching(/Precision/), expect.stringMatching(/Special Attack/),
  ]));
  expect(focus.entries.find(e => e.name === "Doombot (Skill)")?.conditions[0].form).toBe("Passive");
});

it.each([
  { effect: "Self-Repair", kit: 8, team: 3, unmarked: ["Guillotine 2099"] },
  { effect: "Cleanse", kit: 9, team: 1, unmarked: ["War Machine"] },
  { effect: "Vigilance", kit: 8, team: 2, unmarked: ["Hit-Monkey", "Gwenpool"] },
  { effect: "Immortality", kit: 5, team: 2, unmarked: ["Corvus Glaive"] },
  { effect: "Flourish", kit: 1, team: 3, unmarked: [] },
  { effect: "Glancing", kit: 4, team: 0, unmarked: [] },
  { effect: "Instinct", kit: 4, team: 0, unmarked: [] },
  { effect: "Resonance", kit: 4, team: 0, unmarked: ["Phyla-Vell"] },
  { effect: "Stimulate", kit: 1, team: 3, unmarked: [] },
  { effect: "Vitality", kit: 1, team: 3, unmarked: [] },
  { effect: "Cunning", kit: 2, team: 1, unmarked: [] },
  { effect: "Reinforce", kit: 3, team: 0, unmarked: [] },
  { effect: "Death Immunity", kit: 2, team: 1, unmarked: [] },
  { effect: "Undying", kit: 2, team: 0, unmarked: [] },
])("includes every $effect source without guessing a form", ({ effect, kit, team, unmarked }) => {
  const guide = guideForEffect(effect, "abilities");
  expect(guide?.direction).toBe("GAIN");
  const entries = guide!.entries;
  expect(entries.filter(e => !e.conditions[0].needs.length)).toHaveLength(kit);
  expect(entries.filter(e => e.conditions[0].needs.length)).toHaveLength(team);
  expect(entries.filter(e => e.conditions.some(c => !c.form)).map(e => e.name)).toEqual(unmarked);
  for (const { conditions } of entries) {
    for (const { detail } of conditions) {
      expect(detail).not.toMatch(/legacy|imported base text|unresolved|check the in-game/i);
    }
  }
});

it("only lists playable champions and keeps self-protection out of counter results", () => {
  for (const guide of [...guides, ...abilityGuides]) {
    expect(guide.entries.length).toBeGreaterThan(0);
    const participants = guide.entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]);
    expect(participants).not.toContain("Nameless Grandmaster");
  }
  for (const name of ["Death Immunity", "Power Manipulation", "Power Rate Reduction", "Root"]) {
    expect(guideForEffect(name)).toBeUndefined();
  }
  expect(guideForEffect("Root", "abilities")?.direction).toBe("INFLICT");
});

it("keeps kit access independent of optional partners and avoids converting a cooldown into a trigger", () => {
  const conditions = (effect: string, name: string) => guideForEffect(effect, "abilities")!
    .entries.find(e => e.name === name)!.conditions;
  expect(conditions("Fury", "Medusa")[0]).toMatchObject({
    needs: [], form: "Buff", detail: expect.stringMatching(/every 3 seconds/),
  });
  expect(conditions("Indestructible", "Killmonger")[0]).toMatchObject({
    needs: [], detail: expect.stringMatching(/SP2.*3 Indestructible Charges/),
  });
  expect(conditions("Unstoppable", "Wong").map(c => c.detail).join(" ")).not.toMatch(/cooldown ends/);
  expect(conditions("Stun", "Iron Patriot").map(c => c.detail).join(" ")).not.toMatch(/SP3/);
  expect(conditions("Bleed", "Jabari Panther")).toHaveLength(2);
  expect(conditions("Bleed", "Warlock")[0].form).toBe("");
});

it("keeps alternative paths separate from teammates needed together", () => {
  const teams = (effect: string, name: string) => guideForEffect(effect, "abilities")!
    .entries.find(e => e.name === name)!.conditions.map(c => c.needs);
  expect(teams("Fury", "Daredevil (Classic)")).toEqual([[["Black Tarantula"]], [["Bullseye"], ["Elektra"]]]);
  expect(teams("Heal Block", "Thing")).toEqual([[["Invisible Woman"], ["Mister Fantastic"], ["Human Torch", "Super-Skrull"]]]);
  for (const effect of ["Energy Vulnerability", "Exhaustion", "Fatigue"]) {
    expect(teams(effect, "Spot")).toEqual([[["Spider-Punk"], ["Jessica Jones"]]]);
  }
});

it("keeps the survival effects distinct and includes their activation limits", () => {
  const death = guideForEffect("Death Immunity", "abilities")!;
  expect(death.entries.map(e => e.name)).toEqual(["The Serpent", "Black Widow (Claire Voyant)", "Moondragon"]);
  expect(death.entries[0].conditions[0]).toMatchObject({
    form: "Buff", needs: [], detail: expect.stringMatching(/Once per fight.*Dread.*5–8 seconds/),
  });
  expect(death.entries[1].conditions[0]).toMatchObject({
    form: "Buff", needs: [], detail: expect.stringMatching(/SP3.*Death Touch/),
  });
  expect(death.entries[2].conditions[0]).toMatchObject({
    form: "Passive", needs: [["Phyla-Vell"]], detail: expect.stringMatching(/6 seconds/),
  });
  const undying = guideForEffect("Undying", "abilities")!;
  expect(undying.entries.map(e => e.name)).toEqual(["Morbius", "Franken-Castle"]);
  for (const entry of undying.entries) {
    expect(entry.conditions[0]).toMatchObject({
      form: "Passive", needs: [], detail: expect.stringMatching(/only prevents knockouts from non-hit damage/i),
    });
  }
});

it("distinguishes multiple forms, dormant effects and alternative teammates", () => {
  const conditions = (effect: string, name: string) => guideForEffect(effect, "abilities")!
    .entries.find(e => e.name === name)!.conditions;
  expect(conditions("Glancing", "Maestro").map(c => c.form)).toEqual(["Buff", "Passive"]);
  expect(conditions("Resonance", "Heimdall").map(c => c.form)).toEqual(["Buff", "Passive"]);
  expect(conditions("Resonance", "Phyla-Vell")).toMatchObject([{ form: "Buff" }, { form: "", kind: "Dormant Resonance" }]);
  expect(conditions("Cunning", "Spider-Man Noir")[0].needs).toEqual([["Hobgoblin (Phil Urich)", "Kraven", "Vulture"]]);
  expect(conditions("Flourish", "The Serpent")[0].needs).toEqual([["Odin", "The Destroyer"]]);
});

it("preserves the alternate partners and distinct triggers on the new Gains guides", () => {
  const conditions = (effect: string, name: string) => guideForEffect(effect, "abilities")!
    .entries.find(e => e.name === name)!.conditions;
  expect(conditions("Self-Repair", "Viv Vision")[0].needs).toEqual([["Vision", "Vision (Age Of Ultron)"]]);
  expect(conditions("Self-Repair", "Guillotine 2099")[0]).toMatchObject({ kind: "Digi-Souls", form: "" });
  expect(conditions("Cleanse", "Jabari Panther")[0].detail).toMatch(/Stun.*8 seconds/);
  expect(conditions("Cleanse", "Baron Zemo")).toHaveLength(2);
  expect(conditions("Vigilance", "Gladiator")).toHaveLength(2);
  expect(conditions("Vigilance", "Vox")).toHaveLength(2);
  expect(conditions("Vigilance", "Hit-Monkey")[0]).toMatchObject({ kind: "Special Attack 1", form: "" });
  expect(conditions("Vigilance", "Gwenpool")[0]).toMatchObject({
    kind: "Fourth Wall Crawler", form: "", needs: [["Spider-Ham"]], detail: expect.stringMatching(/Bleeding/),
  });
  expect(conditions("Immortality", "Corvus Glaive")[0]).toMatchObject({
    kind: "Glaive of Immortality", form: "", detail: expect.stringMatching(/4 Glaive Charges.*2.*Well-Timed Block/),
  });
  expect(conditions("Immortality", "Dark Phoenix").map(c => c.form)).toEqual(["Buff", "Passive"]);
  expect(conditions("Immortality", "Dazzler")[0]).toMatchObject({
    needs: [["Black Widow (Claire Voyant)", "Hulk (Immortal)", "Kindred"]],
    detail: expect.stringMatching(/once per quest.*6 seconds/i),
  });
  expect(conditions("Immortality", "Kraven")[0]).toMatchObject({
    needs: [["Spider-Man (Classic)", "Spider-Man (Symbiote)"]],
    detail: expect.stringMatching(/once per fight.*8 seconds/i),
  });
});

it("highlights Cleanse passives without treating War Machine’s charges as a passive", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1920);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Cleanse", "abilities")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const passive = el.querySelector<HTMLButtonElement>('[aria-label="Highlight champions by effect form"] button')!;
    expect(passive.textContent).toBe("Passive");
    const warMachine = el.querySelector<HTMLButtonElement>('figure button[aria-label^="War Machine ·"]')!;
    await act(async () => warMachine.click());
    expect(el.querySelector("aside h3")?.textContent).toMatch(/^Support Boost/);
    expect(el.querySelector("aside h3 small")?.textContent).toBe("Form unspecified");
    expect(el.querySelector("aside")?.textContent).toMatch(/2 Cleanse Charges/i);
    await act(async () => passive.click());
    expect(warMachine.dataset.dim).toBe("true");
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain("9 of 10 highlighted");
    expect(el.querySelector("aside h3")?.textContent).toContain("Passive");
  } finally {
    await act(async () => root.unmount());
  }
});

it("links to Gains and filters Fury buffs separately from passives", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  const root = createRoot(el);
  const guide = guideForEffect("Fury", "abilities")!;
  try {
    expect(guideProps(guideForEffect("Bleed")!).modes.Gains).toBe(guide.slug);
    expect(guideProps(guide).index.every(row => gains.some(g => g.slug === row.slug))).toBe(true);
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    expect(el.querySelector('nav[aria-label="Guide type"] a[aria-current]')?.textContent).toBe("Gains");
    expect(el.querySelector("figure img")?.getAttribute("alt")).toBe("Champions who gain Fury");
    const filters = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    expect(filters.map(f => f.textContent)).toEqual(["Buff", "Passive"]);
    expect(filters[0].querySelector('[data-ring="true"] [data-effect-icon]')).toBeTruthy();
    expect(filters[1].querySelector('[data-ring="false"] [data-effect-icon]')).toBeTruthy();
    await act(async () => filters[0].click());
    const buffs = guide.entries.filter(e => e.conditions.some(c => c.form === "Buff"));
    expect(el.querySelectorAll('figure button[data-dim="false"]')).toHaveLength(buffs.length);
    expect(el.querySelector('a[href$="group=ABILITY&direction=GAIN&form=BUFF"]')?.textContent).toContain("Glossary");
    await act(async () => filters[1].click());
    expect(el.querySelector('a[href$="group=ABILITY&direction=GAIN&form=PASSIVE"]')?.textContent).toContain("Glossary");
  } finally {
    await act(async () => root.unmount());
  }
});

it("switches between Bleed guides and opens ability sources for the selected champion", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const guide = guideForEffect("Bleed", "abilities")!;
  try {
    expect(guideProps(guideForEffect("Bleed")!).modes.Inflicts).toBe(guide.slug);
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    expect(el.querySelector('nav[aria-label="Guide type"] a')?.getAttribute("href")).toBe("/glossary/guides/bleed");
    expect(el.querySelector("figure img")?.getAttribute("alt")).toBe("Champions who inflict Bleed");
    const filters = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    expect(filters.map(f => f.textContent)).toEqual(["Debuff", "Passive", "Instant"]);
    expect(filters.map(f => f.querySelector('[data-ring]')?.getAttribute("data-ring"))).toEqual(["true", "false", undefined]);
    expect(filters[2].querySelector("svg")).toBeTruthy();
    expect(el.querySelector('figure button[aria-label^="Punisher "]')?.getAttribute("aria-label")).toMatch(/Debuff .*Passive/);
    expect(el.querySelector('figure button[aria-label^="Apocalypse "]')?.getAttribute("aria-label")).not.toMatch(/Debuff|Passive|Instant/);
    const picker = el.querySelector("details")!;
    expect(picker.querySelector("summary small")?.textContent).toBe(`Guide 3 of ${inflicts.length}`);
    expect(new URL(picker.querySelector<HTMLImageElement>("summary img")!.src).pathname).toBe("/api/game-icons/glossary-icons/bleed.svg");
    expect(el.querySelector('a[aria-label^="Previous effect"]')?.getAttribute("href")).toBe("/glossary/guides/abilities-armor-break");
    expect(el.querySelector('a[aria-label^="Next effect"]')?.getAttribute("href")).toBe("/glossary/guides/abilities-incinerate");
    await act(async () => {
      picker.open = true;
      picker.dispatchEvent(new Event("toggle"));
    });
    expect(picker.querySelectorAll("nav [data-effect-icon]")).toHaveLength(inflicts.length);
    expect(picker.querySelector("nav a")?.getAttribute("href")).toBe("/glossary/guides/abilities-stun");
    expect(el.querySelector("a[download]")?.getAttribute("href")).toBe("/effect-guides/abilities-bleed.webp");
    await act(async () => el.querySelector<HTMLButtonElement>('button[aria-label^="Doctor Strange ·"]')!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Black Widow (Claire Voyant)");
    expect(dialog.querySelector('h3 [data-ring="true"] [data-effect-icon]')).toBeTruthy();
    expect(dialog.querySelector("a")?.getAttribute("href")).toBe("/glossary/" + guide.id + "?group=ABILITY&q=Doctor%20Strange&exact=1&direction=INFLICT");
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});

it("shows Unblockable counter types and links each counter to the ability that makes it work", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1440);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Unblockable")!;
    const gainsGuide = guideForEffect("Unblockable", "abilities")!;
    expect(guideProps(gainsGuide).modes.Counters).toBe(guide.slug);
    expect(guideProps(guide).modes.Gains).toBe(gainsGuide.slug);
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    const reader = el.querySelector("aside")!;
    const select = (name: string) => act(async () => {
      el.querySelector<HTMLButtonElement>(`figure button[aria-label^="${name} ·"]`)!.click();
    });
    const source = () => reader.querySelector("a")?.getAttribute("href");
    const filters = [...el.querySelectorAll<HTMLButtonElement>('[aria-label="Highlight champions by counter type"] button')];
    expect(filters.map(b => b.querySelector("span")?.textContent)).toEqual(["7", "9", "10", "4", "9"]);
    expect(el.querySelector("a[download]")?.getAttribute("href")).toBe("/effect-guides/unblockable.webp");
    expect(el.querySelector('a[href="/glossary/913"]')).toBeTruthy();
    expect(el.querySelector('a[href="/glossary?category=Unblockable%20Counters#effects-results"]')?.textContent)
      .toContain("See effects that counter Unblockable");
    expect(el.querySelector('a[href*="group=IMMUNITY"],a[href*="group=RESISTANCE"]')).toBeNull();
    expect(el.querySelector('a[href="/glossary/guides/abilities-fear"]')).toBeTruthy();
    await act(async () => filters[0].click());
    expect(el.querySelectorAll('figure button[data-dim="false"]')).toHaveLength(7);
    expect(reader.textContent).toMatch(/Kushala.*Blessing of Wisdom.*non-Science/);
    expect(source()).toBe("/glossary/967?group=ABILITY&q=Kushala&exact=1&direction=GAIN");
    await select("Spot");
    expect(reader.textContent).toMatch(/Optional synergy.*Choose one.*Magik.*Mephisto/);
    await act(async () => filters[1].click());
    expect(reader.textContent).toContain("Specials only");
    await select("Chee'Ilth");
    expect(reader.textContent).toContain("Required teammateKushala");
    await act(async () => filters[2].click());
    await select("The Overseer");
    expect(reader.textContent).toContain("Required teammateLizard");
    expect(source()).toBe("/glossary/893?group=ABILITY&q=The%20Overseer&exact=1&direction=GAIN");
    await select("M.O.D.O.K.");
    expect(reader.textContent).toContain("Defender only");
    await act(async () => filters[3].click());
    expect(el.querySelectorAll('figure button[data-dim="false"]')).toHaveLength(4);
    expect(source()).toBe("/glossary/967?group=ABILITY&q=Lady%20Deathstrike&exact=1&direction=INFLICT");
    await select("She-Hulk (Deathless)");
    expect(source()).toContain("/glossary/2922?");
    await select("Spiral");
    expect(source()).toBe("/glossary/747?group=ABILITY&q=Spiral&exact=1&direction=INFLICT");
    await select("The Destroyer");
    expect(reader.textContent).toMatch(/Choose one.*Maestro.*The Overseer/);
    const fear = filters.find(button => button.textContent?.includes("Fear"))!;
    await act(async () => fear.click());
    const providers = guideForEffect("Fear", "abilities")!.entries.map(entry => entry.name).sort();
    const highlighted = [...el.querySelectorAll('figure button[data-dim="false"]')];
    expect(highlighted.map(b => b.getAttribute("aria-label")!.split(" · ")[0]).sort()).toEqual(providers);
    await select("She-Hulk (Deathless)");
    expect(reader.textContent).toContain("non-Skill");
    expect(reader.querySelector("section h3")?.textContent).toContain("Fear");
    expect(reader.querySelectorAll("section h3 [data-counter-icon]")).toHaveLength(2);
    const title = el.querySelector('figure button[aria-label^="She-Hulk (Deathless) ·"]')?.getAttribute("title");
    expect(title).toContain("Remove Unblockable");
    expect(title).toContain("Fear");
    expect(reader.querySelector('a[href^="/glossary/772?"]')?.getAttribute("href")).toContain("direction=INFLICT");
    expect(reader.querySelector('a[href^="/glossary/2922?"]')).toBeTruthy();
    await select("White Tiger");
    expect(reader.textContent).toContain("SP3");
    await act(async () => fear.click());
    expect(el.querySelectorAll("figure button[data-dim]")).toHaveLength(0);
    expect(reader.querySelectorAll("nav button[aria-pressed]")).toHaveLength(38);
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps every relevant ability link and its triggers together when one champion has multiple counters", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1440);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Unstoppable")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    await act(async () => el.querySelector<HTMLButtonElement>('figure button[aria-label^="Shang-Chi ·"]')!.click());
    const sections = el.querySelectorAll("aside section");
    expect(sections).toHaveLength(2);
    expect(sections[0].querySelectorAll("li")).toHaveLength(2);
    expect(sections[0].querySelector("a")?.getAttribute("href")).toBe("/glossary/2902?group=ABILITY&q=Shang-Chi&exact=1&direction=INFLICT");
    expect(sections[1].querySelector("a")?.getAttribute("href")).toBe("/glossary/880?group=ABILITY&q=Shang-Chi&exact=1&direction=INFLICT");
    expect(sections[1].textContent).toContain("Slow");
  } finally {
    await act(async () => root.unmount());
  }
});

it("highlights a named counter across sections and leads with its conditions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport(1440);
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    const guide = guideForEffect("Unstoppable")!;
    await act(async () => root.render(<EffectGuide {...guideProps(guide)}/>));
    const key = () => el.querySelector<HTMLButtonElement>('[aria-controls="counter-effects"]')!;
    await act(async () => key().click());
    const slow = [...el.querySelectorAll<HTMLButtonElement>('#counter-effects button')]
      .find(button => button.textContent?.startsWith("Slow"))!;
    await act(async () => slow.click());
    expect(key().getAttribute("aria-expanded")).toBe("false");
    const count = guide.entries.filter(e => e.conditions.some(c => c.source?.name === "Slow")).length;
    expect(el.querySelectorAll('figure button[data-dim=false]')).toHaveLength(count);
    const target = el.querySelector<HTMLButtonElement>('figure button[aria-label^="Shang-Chi ·"]')!;
    expect(target.getAttribute("data-dim")).toBe("false");
    await act(async () => target.click());
    expect(el.querySelector("aside section h3")?.textContent).toContain("Slow");
    expect(el.querySelectorAll("aside nav button[aria-pressed]")).toHaveLength(count);
    await act(async () => el.querySelector<HTMLButtonElement>('[aria-label="Clear Slow highlight"]')!.click());
    expect(el.querySelectorAll('figure button[data-dim]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps poster targets and all alternate activation groups attached to their own counter", () => {
  expect(new Set(guides.map(g => g.slug)).size).toBe(guides.length);
  for (const guide of guides) {
    expect(resolveEffectIcon({ name: guide.effect, iconUrl: guide.iconUrl }).source).not.toBe("generic");
    const { portraits, titles } = guideProps(guide);
    expect(new Set(guide.entries.map(e => e.name)).size).toBe(guide.entries.length);
    for (const entry of guide.entries) {
      const [x,y,width,height] = entry.rect;
      expect(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1080 && y + height <= 1920).toBe(true);
      expect(portraits[entry.name]).toBeTruthy();
      for (const c of entry.conditions) {
        expect(titles[c.group]).toBeTruthy();
        expect(c.kind).not.toBe("duration");
        if (guide.mechanics) {
          expect(c.source?.id).toBeGreaterThan(0);
          expect(c.source?.name).toBeTruthy();
          expect(entry.portraitSize).toBeGreaterThan(0);
          expect(entry.portraitSize).toBeLessThanOrEqual(Math.min(width, height));
          expect(entry.name).not.toBe("Nameless Grandmaster");
          expect(c.detail).toBeTruthy();
        } else {
          expect(c.needs.length > 0).toBe(c.group === 2 || c.group === 5);
        }
        for (const team of c.needs) {
          expect(team.length).toBeGreaterThan(0);
          expect(team).not.toContain(entry.name);
          expect(team.every(name => portraits[name])).toBe(true);
        }
      }
    }
  }
  const sources = (effect: string, name: string) => guideForEffect(effect)!.entries.find(e => e.name === name)!.conditions;
  expect(sources("Miss", "Mister Fantastic (Victorious)")[0].needs).toHaveLength(3);
  expect(sources("Evade", "The Serpent").map(c => c.source?.name)).not.toContain("Coldsnap");
  expect(sources("Bleed", "Galan")[0].needs).toEqual([["Purgatory"], ["Dormammu", "Magik", "Mephisto", "The Hood"]]);
  expect(sources("Bleed", "Magik")[0].needs).toEqual([["Purgatory"]]);
  expect(sources("Bleed", "Purgatory")[0].needs).toEqual([["Dormammu", "Magik", "Mephisto", "The Hood"]]);
  expect(sources("Nullify", "Human Torch (Victorious)")[0].needs.map(s => s.length)).toEqual([1,1,1]);
  expect(sources("Stagger", "Crossbones").map(c => c.needs.length).sort()).toEqual([1,2]);
});

it("uses the same icons in each matchup reader and its saved infographic", () => {
  for (const { mechanics, entries } of guides) {
    if (!mechanics) continue;
    const ids = new Set(entries.flatMap(e => e.conditions.map(c => c.source!.id)));
    expect(Object.keys(mechanics.icons).map(Number).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const [x, y, side] = mechanics.icons[id]!;
      expect(side).toBeGreaterThanOrEqual(28);
      // The reader samples a badge from a portrait that actually offers this ability.
      expect(entries.some(({ conditions, rect: [left, top, w, h] }) =>
        conditions.some(c => c.source?.id === id) &&
        x >= left && y >= top && x + side <= left + w && y + side <= top + h
      )).toBe(true);
    }
  }
});

it("shows partner names, separate choices and a link to the source from a portrait", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const guide = guideForEffect("Bleed")!;
  try {
    await act(async () => root.render(<EffectGuide {...guideProps(guide)} />));
    const picker = el.querySelector("details")!;
    expect(new URL(picker.querySelector<HTMLImageElement>("summary img")!.src).pathname).toBe("/api/game-icons/glossary-icons/bleed.svg");
    expect(el.querySelector("#counter-list")).toBeNull();
    expect(el.querySelector('a[aria-label="Back to effect guides"]')?.getAttribute("href")).toBe("/effect-guides");
    expect(el.textContent).not.toContain("Show list");
    expect(el.querySelector('a[href$="group=IMMUNITY"]')?.textContent).toBe("69 Immunity");
    expect(el.querySelector('a[href$="group=RESISTANCE"]')?.textContent).toBe("25 Resistance");
    const glossary = [...el.querySelectorAll("a")].find(a => a.textContent?.includes("Glossary"));
    expect(glossary?.getAttribute("href")).toBe("/glossary/" + guide.id + "?group=IMMUNITY");
    expect(picker.querySelector("nav")).toBeNull();
    await act(async () => {
      picker.open = true;
      picker.dispatchEvent(new Event("toggle"));
    });
    expect(picker.querySelectorAll("nav [data-effect-icon]")).toHaveLength(guides.length);
    expect(picker.querySelector("nav a[aria-current]")?.getAttribute("href")).toBe("/glossary/guides/bleed");
    await act(async () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(picker.open).toBe(false);
    expect(el.querySelectorAll("figure button")).toHaveLength(guide.entries.length);
    const download = el.querySelector("a[download]");
    expect(download?.textContent?.trim()).toBe("Save infographic");
    expect(download?.getAttribute("href")).toBe("/effect-guides/bleed.webp");
    await act(async () => el.querySelector<HTMLButtonElement>('[aria-label="Zoom poster"]')!.click());
    expect(el.querySelector("figure")?.getAttribute("data-zoom")).toBe("true");
    await act(async () => el.querySelector<HTMLButtonElement>('button[aria-label^="Galan ·"]')!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Required teammate");
    expect(dialog.textContent).toContain("Choose one");
    expect(dialog.querySelectorAll("section img")).toHaveLength(5);
    expect(dialog.querySelector("a")?.getAttribute("href")).toBe("/glossary/" + guide.id + "?group=IMMUNITY&q=Galan&exact=1");
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close champion details"]')!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});
