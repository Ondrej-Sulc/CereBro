import type { ChampionKitEffect, ChampionKitPartnerSources, ChampionKitSourceGroup } from "./champion-kit";
import type { SynergySourceDisplay } from "@cerebro/core/domain/champion-kit-source-display";

export * from "@cerebro/core/domain/champion-kit-source-display";

type Partner = ChampionKitPartnerSources["champions"][number];
type PartnerDisplay = {
  mode: "SINGLE" | "OR" | "AND" | "UNKNOWN";
  partners: Array<Partner & { shortName?: string; stars?: string }>;
  fallbackRequirement?: string;
};

export function formatSynergyStars(stars: number[] = []): string {
  const sorted = [...new Set(stars)].sort((a, b) => a - b);
  if (sorted.some(star => !Number.isInteger(star) || star < 1 || star > 7)) return "";
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push(start === sorted[i] ? `${start}★` : `${start}–${sorted[i]}★`);
  }
  return ranges.join(", ");
}

// Personal names identify variants independently. Titles like “Infinity War” do not.
const personalNames = new Set(["Claire Voyant", "Jane Foster", "Jessica Drew", "Joaquin Torres",
  "Kamala Khan", "Miles Morales", "Robbie Reyes", "Sam Wilson"]);

export function synergyPartners(champions: Partner[], requirement?: string): PartnerDisplay {
  const partners = champions.map(champion => {
    const suffix = champion.name.match(/ \(([^()]+)\)$/)?.[1];
    return { ...champion, shortName: suffix && personalNames.has(suffix) ? suffix : undefined };
  });
  const unknown: PartnerDisplay = { mode: "UNKNOWN", partners,
    fallbackRequirement: requirement && !/[{}]|\b(?:unresolved|legacy|audit)\b/i.test(requirement) ? requirement : undefined };
  if (!requirement) return champions.length === 1 ? { mode: "SINGLE", partners } : unknown;

  // Split only after a complete rarity group. Names may contain parentheses and punctuation.
  const parts = requirement.trim().split(/(?<=★\))\s+(OR|AND)\s+/i);
  if (parts.length !== champions.length * 2 - 1) return unknown;
  const mode = parts[1]?.toUpperCase() ?? "SINGLE";
  if (mode !== "OR" && mode !== "AND" && mode !== "SINGLE") return unknown;
  const stars = new Map<string, string>();
  for (let i = 0; i < parts.length; i += 2) {
    if (i && parts[i - 1].toUpperCase() !== mode) return unknown;
    const member = parts[i].match(/^(.+?) \(([1-7]★(?:\/[1-7]★)*)\)$/);
    if (!member) return unknown;
    stars.set(member[1].toLowerCase(), formatSynergyStars(member[2].match(/[1-7]/g)!.map(Number)));
  }
  const names = partners.map(p => p.name.toLowerCase());
  if (new Set(names).size !== names.length || names.some(name => !stars.has(name))) return unknown;
  return { mode, partners: partners.map((p, i) => ({ ...p, stars: stars.get(names[i]) })) };
}

function activation(source: SynergySourceDisplay, row?: ChampionKitPartnerSources): PartnerDisplay {
  const { references, champions } = source;
  const first = references[0];
  const display = synergyPartners(champions, row?.partnerRequirement);
  if (display.mode === "SINGLE" && references.every(ref => ref.level === first.level
    && ref.partnerRarities?.length && formatSynergyStars(ref.rarities) === formatSynergyStars(first.rarities))) {
    // Same owner and level, with only one partner, so no pairings can be invented.
    display.partners[0].stars = formatSynergyStars(references.flatMap(ref => ref.partnerRarities!));
  } else if (references.some(ref => ref.partnerRequirement !== first.partnerRequirement)) {
    // Varying requirements stay with the individual references.
    return { mode: display.mode, partners: display.partners.map(p => ({ ...p, stars: undefined })) };
  }
  return display;
}

function withoutStackNote(condition: string) {
  return condition.replace(/; this synergy does not stack\.?$/i, ".")
    .replace(/\b(this|the) non-stacking synergy\b/gi, "$1 synergy");
}

/** Fill a reviewed temporary-effect slot only if the entire surrounding clause agrees. */
function timedEffect(summary: string, reviewed: string, source: SynergySourceDisplay, row: ChampionKitPartnerSources,
  group: ChampionKitSourceGroup, effect: ChampionKitEffect) {
  const [ref] = source.references;
  if (source.references.length !== 1 || !ref.rarities?.length || !row.partnerRequirement || effect.type !== "ABILITY") return reviewed;
  const slot = `temporary ${effect.name}`;
  const parts = reviewed.split(slot);
  if (parts.length !== 2) return reviewed;
  const owner = ref.rarities.map(star => `${star}★`).join("/");
  const header = `Synergy: ${ref.label} (${owner}) with ${row.partnerRequirement}${row.unique ? "; does not stack" : ""}: `;
  const matches = effect.sources.filter(item => item.effectForm === group.effectForm && item.effectDirection === group.effectDirection
    && item.overviewSummary?.trim() === summary && item.rawLabel.toLowerCase().startsWith(header.toLowerCase())
    && item.champions.length === row.champions.length
    && item.champions.every((champion, i) => champion.slug === row.champions[i].slug && champion.name === row.champions[i].name));
  if (matches.length !== 1) return reviewed;
  const raw = matches[0].rawLabel.slice(header.length);
  if (!raw.startsWith(parts[0])) return reviewed;
  const match = raw.slice(parts[0].length).match(/^([+-]?\d+(?:\.\d+)?%) (.+?) for (\d+(?:\.\d+)?) seconds?(.*)$/);
  if (!match || match[2] !== effect.name || (match[4] !== parts[1] && match[4] !== `,${parts[1]}`)) return reviewed;
  return `${parts[0]}${match[1]} ${effect.name} for ${match[3]}s${parts[1]}`
    .replace(/ refreshed when ([A-Z]\w+ing [A-Z]\w+)\.$/, ". $1 refreshes it.");
}

export function synergySourcePresentation(source: SynergySourceDisplay, group: ChampionKitSourceGroup, effect: ChampionKitEffect) {
  const row = group.synergies.find(row => row.links.some(link => `${row.key}:${link.key}` === source.key));
  const nonStacking = row?.unique === true || source.bonus?.nonStacking === true;
  const conditions = source.conditions.map(summary => {
    const reviewed = nonStacking ? withoutStackNote(summary) : summary;
    return row && !source.bonus ? timedEffect(summary, reviewed, source, row, group, effect) : reviewed;
  });
  return { ...activation(source, row), nonStacking, conditions };
}
