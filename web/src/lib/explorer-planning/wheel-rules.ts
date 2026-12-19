import type { QuestSelectionRosterEntry } from "../player-quest-selection";
import type { PlanGuide } from "./guide-types";
import type { PlanSource } from "./route-types";

/** Every tag in a placement's list is required on the same 7★ champion. */
type WheelTags = readonly [string] | readonly [string, string];
export type WheelRules = Readonly<Record<string, WheelTags>>;

// These versions already pin the native quest, traversal, placements and 7★ rule in
// saved plans. Re-review the choice pools if a new layout replaces any chapter.
const layouts = new Map<string, { chapter: 1 | 2 | 3; version: string }>([
  ["quest:me_wheelfate2025_1", { chapter: 1, version: "b82c92bae8e5340871bb3061b0c0dc04def4e1ac518f5f1f388dcbc001262846" }],
  ["quest:me_wheelfate2025_2", { chapter: 2, version: "bd96b36d7f97acee0e8cbb3b5e200141c5adc268d4c5d61bb3089f3ee4306e2e" }],
  ["quest:me_wheelfate2025_3", { chapter: 3, version: "76e7c73228d75b4fe6a87d3d48a0593235bfaf71e3650b82380d5f960433442a" }],
]);

function wheelChapter(source: Pick<PlanSource, "key" | "version">) {
  const layout = layouts.get(source.key);
  return layout && layout.version === source.version ? layout.chapter : undefined;
}

export function isWheelLayout(source: Pick<PlanSource, "key" | "version">): boolean {
  return wheelChapter(source) !== undefined;
}

// The first gates are in the native maps. The later tag pools are the choices
// between fights described at https://forums.playcontestofchampions.com/en/discussion/397075/wheel-of-fate
// Each row gives the placement and defender, then the catalog tags for chapters 1, 2 and 3.
// Reviewed against all three tabs of the public Wheel planner:
// https://docs.google.com/spreadsheets/d/11M8o4v_M7OI9zzoxcX5M3DEnPlYxzOs9oMLDjzuBHt4
const fights = [
  ["20,6:subBoss01ID", "gorr", ["2024"], ["Size: M", "Defensive: Utility"], ["2014"]],
  ["15,6:subBoss02ID", "dazzler", ["2021"], ["Size: S", "Defensive: Utility"], ["Size: L", "Defensive: Tank"]],
  ["10,6:subBoss03ID", "ladydeathstrike",
    ["Size: M", "Metal"], ["Size: S", "Offensive: Burst"], ["Size: L", "Offensive: Raw Damage"]],
  ["5,6:subBoss04ID", "enchantress", ["Psychic Shielding"], ["Avengers", "Male"], ["Mighty Avengers"]],
  ["3,9:subBoss05ID", "thor_ragnarok", ["10 Year Challenge"], ["2016"], ["2017"]],
  ["3,14:subBoss06ID", "arcade",
    ["Villain", "Offensive: Damage Over Time"], ["Size: L", "Offensive: Burst"], ["Size: S", "Offensive: Raw Damage"]],
  ["3,19:subBoss07ID", "leader", ["2022"], ["Thunderbolts"], ["2018"]],
  ["3,24:subBoss08ID", "bullseye", ["2019"], ["Size: M", "X-Men"], ["2025"]],
  ["6,23:subBoss09ID", "humantorch", ["Spider-Verse Heroes"], ["Gamma"], ["2015"]],
  ["11,18:subBoss10ID", "serpent", ["Size: M", "Offensive: Damage Over Time"], ["Size: M", "Offensive: Burst"], ["2023"]],
  ["16,13:subBoss11ID", "spiral", ["Control: Denial"], ["Mercenary"], ["Wakandan"]],
  ["21,8:subBoss12ID", "dust", ["Size: S", "Metal"], ["X-Men"], ["Size: L", "Offensive: Damage Over Time"]],
  ["12,11:finalBossID", "thanos_deathless_trophy", ["X-Force"], ["Guardians of the Galaxy"], ["Dimensional Being"]],
] as const;

/** Bind the whole chapter or none of it. Never guess from a title, guide or defender alone. */
export function wheelRulesForSource(source: PlanSource): WheelRules | undefined {
  const { ref, championRequirement } = source;
  const chapter = wheelChapter(source);
  if (!chapter || ref.kind !== "quest" || source.key !== "quest:" + ref.questId ||
      source.teamLimit !== null || source.simultaneousTeamLimit !== 1 || !championRequirement?.resolved ||
      championRequirement.groups.length !== 1 || championRequirement.groups[0].length !== 1 ||
      championRequirement.groups[0][0] !== "t7" || source.encounters.length !== fights.length) return;

  const placements = new Map(source.encounters.map(fight => [fight.id, fight]));
  const rules: Record<string, WheelTags> = {};
  for (const [suffix, defender, ...chapters] of fights) {
    const id = ref.questId + ":" + suffix;
    const fight = placements.get(id);
    const nodeId = suffix.split(":")[0];
    const node = source.nodes[nodeId];
    if (fight?.kind !== "fight" || fight.gameId !== defender || fight.nodeId !== nodeId ||
        node?.id !== nodeId || node.encounterIds.length !== 1 || node.encounterIds[0] !== id) return;
    rules[id] = chapters[chapter - 1];
  }
  return rules;
}

function fightTags(guide: PlanGuide, encounterId?: string | null) {
  const rules = guide.wheelRules;
  return rules && encounterId && Object.hasOwn(rules, encounterId) ? rules[encounterId] : null;
}

export function wheelFightRequirement(guide: PlanGuide, encounterId?: string | null): string | null {
  const tags = fightTags(guide, encounterId);
  if (!tags) return null;
  const label = tags.join(" and ").replaceAll(":", "");
  return tags.length === 1 ? `Choose a 7★ champion with the ${label} tag.`
    : `Choose a 7★ champion with both the ${label} tags.`;
}

// These catalog names are unique across categories. Normalize only label formatting.
// “Mighty Avengers” must never qualify a champion for “Avengers”.
export function tagName(name: string) {
  return name.trim().replace(/^#\s*/, "").replace(/\s*:\s*|\s+/g, " ").toLowerCase();
}

export function wheelPickError(guide: PlanGuide, entry: QuestSelectionRosterEntry, encounterId: string): string | null {
  const required = fightTags(guide, encounterId);
  if (!required) return null;
  const tags = entry.champion.tags?.map(tag => tagName(tag.name)) ?? [];
  const missing = required.filter(name => !tags.includes(tagName(name)));
  const rarity = entry.stars === 7 ? null : "Requires a 7★ copy.";
  if (!missing.length) return rarity;
  const label = missing.join(" and ").replaceAll(":", "");
  const reason = missing.length === 1 ? `Missing the ${label} tag.` : `Missing both the ${label} tags.`;
  return rarity ? `${rarity} ${reason}` : reason;
}
