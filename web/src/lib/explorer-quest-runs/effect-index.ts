import { readAbilitySource } from "@cerebro/core/domain/ability-source";
import { formatGameText } from "@cerebro/core/domain/champion-ability-text/renderer";
import { getFromCache } from "@/lib/cache";
import { isChampionKitSourceAvailableAtRarity, projectResistanceLinks, summarizeChampionKitSource } from "@/lib/champion-kit";
import { attachResistances, getResistanceIndex } from "@/lib/data/champion-resistances";
import { prisma } from "@/lib/prisma";
import { rosterKitIcons } from "@/lib/roster-kit-options";
import { exactEffectIcon } from "@/lib/native-effect-icons";
import type { RunEffect, RunEffectIndex } from "./effects";

const kinds = { ABILITY: "ability", IMMUNITY: "immunity", RESISTANCE: "resistance" } as const;
const directions = { GAIN: "gain", INFLICT: "inflict", UNKNOWN: "unknown" } as const;
const stars = [1, 2, 3, 4, 5, 6, 7];
type Application = { conditional: boolean; requiresAwakening: boolean; stars: Set<number> };
type Group = { effect: RunEffect; categories: { name: string }[]; sources: Map<number, Application> };

/** Match explicit role headings only. “Against a Defender” identifies the target. */
function defenderOnly(condition: string) {
  const heading = condition.replace(/^(?:signature(?:\s+ability)?|dupe|awakened)\s*[,;:–—-]\s*/i, "");
  const defender = heading.match(/^(?:as\s+(?:(?:a|the)\s+)?defender|(?:when(?:ever)?|while)\s+defending|defender(?=[\s-]+only\b|:|$))\b/i);
  if (!defender) return false;
  const rest = heading.slice(defender[0].length).trimStart();
  return !/^(?:and(?:\/or)?|or|\/|&|\+)\s*(?:(?:as|when|while)\s+)?(?:(?:an?|the)\s+)?attack(?:er|ing)\b/i.test(rest);
}

async function buildIndex(): Promise<RunEffectIndex> {
  const [links, resistances] = await Promise.all([
    prisma.championAbilityLink.findMany({
      where: { champion: { isPlayable: true }, synergyChampions: { none: {} } },
      select: {
        id: true, championId: true, type: true, source: true, effectForm: true, effectDirection: true,
        ability: { select: { name: true, iconUrl: true, gameGlossaryTerm: { select: { raw: true } }, categories: { select: { name: true } } } },
      },
    }),
    getResistanceIndex(),
  ]);
  // Verify the source again against the current links. The query already excludes all
  // partner bindings, and most links have no resistance classification to check.
  const resistanceIds = new Set(resistances.map(row => row.championAbilityLinkId));
  const protectedLinks = links.filter(link => resistanceIds.has(link.id)).map(link => ({ ...link, synergyChampions: [] }));
  const attached = attachResistances(protectedLinks, resistances);
  const projected = projectResistanceLinks(attached);
  const groups = new Map<string, Group>();
  const directionalNames = new Set<string>();
  const ordinary = links.filter(link => !resistanceIds.has(link.id));
  const icons = rosterKitIcons([...ordinary, ...attached]);
  for (const link of [...ordinary, ...projected]) {
    const metadata = readAbilitySource(link);
    const condition = formatGameText(metadata.condition).replaceAll("_", " ").trim();
    // Older sources can contain a synergy requirement even without a partner row.
    if (/\bsynerg(?:y|ies)\b/i.test(condition) || defenderOnly(condition)) continue;
    const kind = kinds[link.type];
    const name = link.ability.name.trim();
    if (!name) continue;
    const effect: RunEffect = kind === "ability" ? { kind, name, direction: directions[metadata.effectDirection] } : { kind, name };
    if (kind === "ability" && metadata.effectDirection !== "UNKNOWN") directionalNames.add(name);
    const key = kind + ":" + (effect.direction ?? "") + ":" + name;
    const group: Group = groups.get(key) ?? {
      effect, sources: new Map(), categories: kind === "ability" ? link.ability.categories ?? [] : [],
    };
    const source = group.sources.get(link.championId) ?? { conditional: true, requiresAwakening: true, stars: new Set<number>() };
    if (!condition || /^(?:always active|at all times)\.?$/i.test(condition)) source.conditional = false;
    // A single other source (including an unrecorded one) rules out a signature-only requirement.
    if (source.requiresAwakening && summarizeChampionKitSource(condition) !== "Signature ability") source.requiresAwakening = false;
    for (const star of stars) {
      if (isChampionKitSourceAvailableAtRarity(link.source, star)) source.stars.add(star);
    }
    group.sources.set(link.championId, source);
    groups.set(key, group);
  }

  const index: RunEffectIndex = { effects: [], champions: {} };
  // Database iteration order must not affect IDs or results for repeated applications.
  const sorted = [...groups.values()].sort(({ effect: a }, { effect: b }) =>
    a.kind.localeCompare(b.kind, "en") || a.name.localeCompare(b.name, "en") ||
    (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
    (a.direction ?? "").localeCompare(b.direction ?? "", "en"));
  const categories = new Map<string, number[]>();
  for (const { effect, sources, categories: memberships } of sorted) {
    // An unrecorded direction needs its own label only alongside a known one.
    if (effect.direction === "unknown" && !directionalNames.has(effect.name)) delete effect.direction;
    const artwork = icons.get(effect.name);
    const iconUrl = exactEffectIcon(effect.name, artwork?.iconUrl);
    if (artwork) effect.color = artwork.color;
    if (iconUrl) effect.iconUrl = iconUrl;
    const id = index.effects.push(effect) - 1;
    for (const { name } of memberships) {
      const members = categories.get(name) ?? [];
      members.push(id);
      categories.set(name, members);
    }
    for (const [championId, source] of sources) {
      (index.champions[championId] ??= []).push(id);
      if (source.conditional) {
        index.conditional ??= {};
        (index.conditional[championId] ??= []).push(id);
      }
      if (source.requiresAwakening) {
        index.requiresAwakening ??= {};
        (index.requiresAwakening[championId] ??= []).push(id);
      }
      if (source.stars.size !== stars.length) {
        index.rarities ??= {};
        (index.rarities[championId] ??= {})[id] = stars.filter(star => source.stars.has(star));
      }
    }
  }
  // Keep the original application IDs so rarity and awakening are checked together.
  for (const [name, members] of [...categories].sort(([a], [b]) => a.localeCompare(b, "en"))) {
    index.effects.push({ kind: "category", name, members });
  }
  return index;
}

/** Cleared with the other public catalogs when champion data changes. */
export function getRunEffectIndex() {
  return getFromCache("all-champions-quest-effects-v6", 300, buildIndex);
}
