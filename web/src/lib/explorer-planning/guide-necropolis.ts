import type { Prisma } from "@prisma/client";
import type { QuestSelectionRestrictions } from "../player-quest-selection";
import { presetLabels } from "./guide-presets";
import { basePlanGuide } from "./guide-rules";
import type { PlanGuide } from "./guide-types";
import { resolveRoute, RouteError } from "./route";
import type { PlanSource, RouteChoices } from "./route-types";

const questId = "me_necropolis_quest";
// Derived by projectQuestSource from the native hash, placements, directed edges and team rules.
// Re-check all named routes and endpoints before enabling challenges on another layout.
const reviewedVersion = "f550c5809df8f01c528bbb1628268299d12b67d689c7c3e60e85a5ac20e24374";
const psychoMan = "me_necropolis_quest:25,48:subBoss13ID";
const sunspot = "me_necropolis_quest:29,48:subBoss39ID";
const grandmaster = "me_necropolis_quest:27,30:finalBossID";
const titaniaGuardian = { "27,26": "26,27", "24,29": "24,30", "24,23": "24,22" };

// Exact playable variants from the native seven-star blueprints, not similarly named raid NPCs.
const deathless = [
  { gameId: "guillotine_nameless", name: "Guillotine (Deathless)" },
  { gameId: "groot_king_deathless", name: "King Groot (Deathless)" },
  { gameId: "vision_deathless", name: "Vision (Deathless)" },
  { gameId: "shehulk_deathless", name: "She-Hulk (Deathless)" },
  { gameId: "thanos_deathless_trophy", name: "Thanos (Deathless)" },
];

// Match the existing Necropolis objective seed by both tag dimensions. Names alone are not unique.
const tagDefinitions = {
  deathless: { name: "Deathless", category: "Organization" },
  god: { name: "God", category: "Attributes" },
  worthy: { name: "Cul's Worthy", category: "Organization" },
  carina: { name: "Carina's Challengers", category: "Carina's Challenges" },
  tenYear: { name: "10 Year Challenge", category: "Carina's Challenges" },
  dimensional: { name: "Dimensional Being", category: "Attributes" },
};

type Challenge = {
  slug: keyof typeof presetLabels;
  tags: (keyof typeof tagDefinitions)[];
  restrictions?: QuestSelectionRestrictions;
  route?: { required: RouteChoices; first: string; third: string; endEncounterId: string };
};

// The four short challenges specify an opening path and a shared finish. The two full
// challenges accept either side. The original seed's route is an optional suggestion.
const challenges: Challenge[] = [
  {
    slug: "masterful-mutants",
    tags: [], restrictions: { requiredClasses: ["MUTANT"] },
    route: {
      required: { "27,26": "26,27", "24,29": "23,29" },
      first: "ex_sauron", third: "ex_americachavez", endEncounterId: psychoMan,
    },
  },
  {
    slug: "deathless",
    tags: ["deathless"], restrictions: { minStarLevel: 7, maxStarLevel: 7 },
  },
  {
    slug: "worthy-gods",
    tags: ["god", "worthy"], restrictions: { requiredTagMode: "ANY" },
    route: {
      required: { "27,26": "26,27", "24,29": "24,30" },
      first: "ex_titania", third: "ex_omegasentinel", endEncounterId: psychoMan,
    },
  },
  {
    slug: "carinas-challengers",
    tags: ["carina"],
    route: {
      required: { "27,26": "28,27", "30,29": "30,30" },
      first: "ex_jubilee", third: "ex_diablo", endEncounterId: sunspot,
    },
  },
  {
    slug: "ten-year-challenge", tags: ["tenYear"],
  },
  {
    slug: "out-of-this-world",
    tags: ["dimensional"],
    route: {
      required: { "27,26": "28,27", "30,29": "31,29" },
      first: "ex_odin", third: "ex_shangchi", endEncounterId: sunspot,
    },
  },
];

export function supportsNecropolisChallenges(source: PlanSource) {
  if (source.ref.kind !== "quest" || source.ref.questId !== questId || source.key !== "quest:" + questId ||
      source.version !== reviewedVersion || source.teamLimit !== 5) return false;
  const placements = new Map(source.encounters.map(e => [e.id, e]));
  if (placements.size !== source.encounters.length || Object.values(source.nodes).some(node =>
    node.encounterIds.some(id => placements.get(id)?.nodeId !== node.id))) return false;
  const final = placements.get(grandmaster);
  if (final?.gameId !== "grandmaster_blackorder" || final.nodeId !== source.end) return false;
  try {
    const full = resolveRoute(source, { choices: titaniaGuardian, strict: true });
    if (full.encounters[0]?.gameId !== "ex_titania" || full.encounters[7]?.gameId !== "ex_guardian" ||
        full.encounters.at(-1)?.id !== grandmaster) return false;
    return challenges.every(({ route }) => {
      if (!route) return true;
      const { encounters } = resolveRoute(source, { rules: route, choices: route.required, strict: true });
      const end = encounters.at(-1);
      return encounters.length === 7 && encounters[0].gameId === route.first && encounters[2].gameId === route.third &&
        end?.id === route.endEncounterId &&
        end.gameId === (route.endEncounterId === psychoMan ? "ex_psychoman" : "ex_sunspot");
    });
  } catch (error) {
    if (error instanceof RouteError) return false;
    throw error;
  }
}

export async function loadNecropolisChallenges(source: PlanSource, db: Pick<Prisma.TransactionClient, "tag">) {
  const tags = await db.tag.findMany({
    where: { OR: Object.values(tagDefinitions) },
    select: { id: true, name: true, category: true },
  });
  const result: PlanGuide[] = [];
  for (const { slug, route, restrictions, tags: names } of challenges) {
    const requiredTags = names.flatMap(key => {
      const expected = tagDefinitions[key];
      const matches = tags.filter(t => t.name === expected.name && t.category === expected.category);
      return matches.length === 1 ? [{ id: matches[0].id, name: expected.name }] : [];
    });
    // Missing tag metadata must not turn a constrained challenge into unrestricted play.
    if (requiredTags.length !== names.length) continue;
    const guide = basePlanGuide(source);
    guide.restrictions.objective = { ...restrictions, requiredTags };
    if (slug === "deathless") {
      guide.requiredTeam = { stars: 7, members: deathless.map(member => ({ ...member })) };
    }
    if (!route) {
      guide.recommendations = [{ slug: "titania-guardian", title: "Titania → Guardian", choices: { ...titaniaGuardian } }];
    }
    result.push({
      ...guide, scopeKey: "preset:" + slug, slug, ...presetLabels[slug],
      rules: route ? { required: { ...route.required }, endEncounterId: route.endEncounterId }
        : { endEncounterId: grandmaster, recommended: { ...titaniaGuardian } },
    });
  }
  return result;
}
