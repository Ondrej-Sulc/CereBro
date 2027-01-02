import catalog from "./effect-guides.json";
import abilities from "./ability-guides.json";
import mechanics from "./mechanic-guides.json";
import { guideSearchKey } from "../effect-guide-ui";

type Direction = "GAIN" | "INFLICT";

export type Guide = {
  effect: string;
  slug: string;
  id: number;
  iconUrl: string | null;
  direction?: Direction;
  mechanics?: {
    category: string;
    titles: string[];
    // One square [left, top, size] per ability, sampled inside the synergy rim.
    icons: Partial<Record<number, number[]>>;
    description: string;
    note: string;
    related?: { slug: string; label: string; detail: string };
  };
  entries: {
    name: string;
    rect: number[];
    // Labeled portraits have a wider tap target than the square used for thumbnails.
    portraitSize?: number;
    conditions: {
      group: number;
      detail: string;
      amount?: string;
      kind?: string;
      form?: string;
      // The same champion can counter an effect through different glossary abilities.
      source?: { id: number; name: string; direction: Direction | "UNKNOWN" };
      // One champion from each set is needed for this specific source.
      needs: string[][];
    }[];
  }[];
};

function directionOf(direction: string, name: string): Direction {
  if (direction === "GAIN" || direction === "INFLICT") return direction;
  throw Error("Missing direction for " + name);
}

const mechanicGuides: Guide[] = mechanics.guides.map(g => ({
  ...g,
  entries: g.entries.map(e => ({
    ...e,
    conditions: e.conditions.map(({ source, ...c }) => ({
      ...c, source: { ...source, direction: source.direction === "UNKNOWN" ? "UNKNOWN" : directionOf(source.direction, e.name) },
    })),
  })),
}));
export const guides: Guide[] = [...catalog.guides, ...mechanicGuides];
export const abilityGuides: Guide[] = abilities.guides.map(g => ({
  ...g, direction: directionOf(g.direction, g.effect),
}));

function makeIndex(collection: Guide[]) {
  return collection.map(({ effect, slug, iconUrl, entries }) => ({
    effect, slug, iconUrl, count: entries.length,
    search: [...new Set(entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]))].map(guideSearchKey).join(" "),
  })).sort((a, b) => b.count - a.count || a.effect.localeCompare(b.effect, "en"));
}
export const guideIndex = makeIndex(guides);
const inflictIndex = makeIndex(abilityGuides.filter(g => g.direction === "INFLICT"));
const gainIndex = makeIndex(abilityGuides.filter(g => g.direction === "GAIN"));

export function guideForEffect(name: string, mode: "counters" | "abilities" = "counters") {
  return (mode === "abilities" ? abilityGuides : guides).find(g => g.effect === name);
}

export function guideForCategory(name: string) {
  return mechanicGuides.find(g => g.mechanics?.category === name);
}

const covers: Record<string, string[]> = {
  "abilities-fury": ["Hulk", "Venom"],
  "abilities-stun": ["Thor", "Hercules"],
  "abilities-regeneration": ["Wolverine", "Deadpool", "Rogue"],
  "abilities-unblockable": ["Juggernaut", "Korg"],
  unblockable: ["Kushala", "Red Guardian"],
  "auto-block": ["Hercules", "Angela"],
  evade: ["Mole Man", "Iceman"],
  miss: ["Human Torch", "Nick Fury"],
  unstoppable: ["She-Hulk", "Shang-Chi"],
  bleed: ["Colossus", "Ultron", "Thing"],
  "abilities-unstoppable": ["Rhino", "Thing"],
  poison: ["Abomination", "Vision"],
  "abilities-armor-break": ["Medusa", "Iron Man"],
  "abilities-bleed": ["Nick Fury", "Archangel"],
  "abilities-precision": ["Shang-Chi", "Rogue"],
  "abilities-incinerate": ["Human Torch", "Sunspot"],
  "abilities-power-gain": ["Hyperion", "Doctor Strange"],
  "abilities-shock": ["Storm", "Shuri", "Doctor Doom"],
  "abilities-pursuit": ["Bastion", "Dazzler"],
  "abilities-heavy-proficiency": ["Sandman", "Wave"],
  "abilities-pierce": ["Valkyrie", "Hulkling"],
  "abilities-steadfast": ["The Leader", "Patriot"],
  "abilities-untouchable": ["Spot", "Photon"],
  "abilities-amplify": ["Agatha Harkness", "Superior Iron Man"],
  "abilities-fervor": ["Medusa", "Morbius"],
  "abilities-grit": ["Beta Ray Bill", "Chee'Ilth"],
  "abilities-undermine": ["Gorr", "Super-Skrull"],
  "abilities-confidence": ["Gladiator"],
  "abilities-rejuvenate": ["Lizard", "Carina Tivan"],
  "abilities-uncanny": ["Jean Grey", "Beast"],
  "abilities-impact": ["Bullseye", "Yelena Belova"],
  "abilities-intensify": ["Galan", "Vox"],
  "abilities-reverb": ["Doctor Bong", "Gentle"],
  "abilities-true-sense": ["Hercules", "Red Goblin"],
  "abilities-true-focus": ["Cyclops (Blue Team)", "The Serpent"],
  "abilities-self-repair": ["Ultron", "Nimrod"],
  "abilities-cleanse": ["Black Cat", "Shang-Chi"],
  "abilities-vigilance": ["Cosmic Ghost Rider", "Silver Surfer"],
  "abilities-immortality": ["Hercules", "Hulk (Immortal)"],
  "abilities-flourish": ["Nico Minoru", "Odin"],
  "abilities-glancing": ["Sersi", "Maestro"],
  "abilities-instinct": ["Superior Iron Man", "Carina Tivan"],
  "abilities-resonance": ["Beta Ray Bill", "Heimdall"],
  "abilities-stimulate": ["Nico Minoru", "Magik"],
  "abilities-vitality": ["Spider-Man (Symbiote)", "Kindred"],
  "abilities-cunning": ["Lumatrix", "Black Tarantula"],
  "abilities-reinforce": ["Gentle", "Northstar"],
  "abilities-death-immunity": ["The Serpent", "Moondragon"],
  "abilities-undying": ["Franken-Castle", "Morbius"],
};

export function coverChampions(guide: Guide) {
  return (covers[guide.slug] ?? []).filter(name => guide.entries.some(entry => entry.name === name));
}

export type GuideType = "counters" | "inflicts" | "gains";
function guideType(direction: Guide["direction"]): GuideType {
  return direction === "GAIN" ? "gains" : direction === "INFLICT" ? "inflicts" : "counters";
}

// Keep the full conditions and portrait coordinates on the server.
export function guideLibrary() {
  const portraits: Record<string, string> = { ...catalog.portraits, ...abilities.portraits, ...mechanics.portraits };
  const shown = new Set<string>();
  const sorted = [...guides, ...abilityGuides].sort((a, b) =>
    b.entries.length - a.entries.length || a.effect.localeCompare(b.effect, "en"));
  const cards = sorted.map(guide => {
    const { effect, slug, iconUrl, direction, entries } = guide;
    const names = entries.map(entry => entry.name);
    // Lead with the chosen cover, then favor faces that haven't appeared yet.
    const champions = [...new Set([...coverChampions(guide), ...names.filter(n => !shown.has(n)), ...names])];
    champions.slice(0, 2).forEach(name => shown.add(name));
    return { effect, slug, iconUrl, type: guideType(direction), champions };
  });
  return { cards, portraits };
}

export function guideProps(guide: Guide) {
  const { titles, date, portraits }: { titles: string[]; date: string; portraits: Record<string, string> } =
    guide.mechanics ? { ...mechanics, titles: guide.mechanics.titles } : guide.direction ? abilities : catalog;
  const index = guide.direction === "GAIN" ? gainIndex : guide.direction === "INFLICT" ? inflictIndex : guideIndex;
  const destination = (list: typeof guideIndex) => (list.find(g => g.effect === guide.effect) ?? list[0]).slug;
  const names = new Set(guide.entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]));
  return {
    guide, index, titles, date,
    modes: { Counters: destination(guideIndex), Inflicts: destination(inflictIndex), Gains: destination(gainIndex) },
    portraits: Object.fromEntries([...names].map(name => [name, portraits[name]])),
  };
}
