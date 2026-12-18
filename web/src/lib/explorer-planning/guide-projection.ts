import type { Prisma } from "@prisma/client";
import type { QuestSelectionRestrictions } from "../player-quest-selection";
import {
  getEffectiveEncounterRecommendedChampions, getObjectiveRecommendationSet, questObjectiveScopeKey,
} from "../quest-objectives";
import { basePlanGuide, hasSwapModeConflict } from "./guide-rules";
import type { EncounterGuide, PlanGuide } from "./guide-types";
import { guideVideoUrl, guideVideos } from "./guide-video";
import { lockedLegacyCopies, resolveLegacyChoices, verifyLegacyBinding, type LegacyBinding } from "./legacy-bindings";
import { legalViews, RouteError } from "./route-graph";
import type { PlanSource } from "./route-types";

export const guideRestrictionSelect = {
  minStarLevel: true, maxStarLevel: true, requiredClasses: true,
  requiredTags: { select: { id: true, name: true }, orderBy: { id: "asc" } },
} as const;
const pathChoice = { questRouteSectionId: true, questRoutePathId: true } as const;

// Shared by the display-only reader and the fully reviewed migration reader.
// No player, account, creator, run, video attribution or progress relations.
export const encounterAdviceSelect = {
  id: true, sequence: true, defenderId: true, routePathId: true, tips: true, videoUrl: true, recommendedTags: true,
  videos: { select: { videoUrl: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  recommendedChampions: { where: { isPlayable: true }, select: { id: true }, orderBy: { id: "asc" } },
  objectiveRecommendationSets: {
    where: { objective: { isVisible: true } },
    select: {
      questObjectiveId: true,
      champions: {
        where: { champion: { isPlayable: true } }, orderBy: [{ order: "asc" }, { championId: "asc" }],
        select: { order: true, champion: { select: { id: true } } },
      },
    },
  },
} satisfies Prisma.QuestEncounterSelect;

export const planGuideSelect = {
  id: true, status: true, teamLimit: true, bannerUrl: true, videoUrl: true, ...guideRestrictionSelect,
  routeSections: { select: { id: true, order: true, parentPathId: true, paths: { select: { id: true, order: true } } } },
  encounters: { select: { ...encounterAdviceSelect, ...guideRestrictionSelect } },
  objectives: {
    where: { isVisible: true }, orderBy: { order: "asc" },
    select: {
      id: true, slug: true, title: true, shortTitle: true, description: true, imageUrl: true,
      isVisible: true, teamLimitOverride: true, ...guideRestrictionSelect, requiredTagMode: true, endpointEncounterId: true,
      routeChoices: { select: { ...pathChoice, isLocked: true } },
      routeRecommendations: {
        orderBy: { order: "asc" },
        select: { slug: true, title: true, choices: { select: pathChoice } },
      },
    },
  },
} satisfies Prisma.QuestPlanSelect;

export type PlanGuideDefinition = Prisma.QuestPlanGetPayload<{ select: typeof planGuideSelect }>;
type Objective = PlanGuideDefinition["objectives"][number];
type Encounter = PlanGuideDefinition["encounters"][number];

function restrictions(row: PlanGuideDefinition | Objective | Encounter): QuestSelectionRestrictions {
  return {
    minStarLevel: row.minStarLevel, maxStarLevel: row.maxStarLevel, requiredClasses: [...row.requiredClasses],
    requiredTags: row.requiredTags.map(({ id, name }) => ({ id, name })),
    requiredTagMode: "requiredTagMode" in row ? row.requiredTagMode : "ALL",
  };
}

export function publicText(value: string | null) {
  if (!value || /discord(?:app)?\.(?:net|com)|\d{15,}/i.test(value)) return null;
  return value.trim() || null;
}

// Keep local and existing public bucket art. Never relay arbitrary user URLs, query strings or avatar paths.
function image(value: string | null) {
  if (!value || !/^(?:\/(?!\/)|https:\/\/storage\.googleapis\.com\/)[\w./-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(value)
    || value.includes("..") || !publicText(value)) return null;
  return value;
}

export function projectEncounterAdvice(
  row: Prisma.QuestEncounterGetPayload<{ select: typeof encounterAdviceSelect }>, objectiveId?: string,
): Omit<EncounterGuide, "restrictions"> {
  const tips = publicText(row.tips);
  const heading = tips?.match(/^#{1,6}[ \t]+([^\r\n]+)(?:\r?\n|$)/);
  // The classic editor stores free-form advice, distinct from required Tag records.
  const tags = row.recommendedTags.map(publicText).filter((tag): tag is string =>
    !!tag && !/\/\/|www\.|[<>@\p{Cc}]/iu.test(tag));
  return {
    headline: heading?.[1].trim() || null,
    tips: heading ? tips!.slice(heading[0].length).trim() || null : tips,
    counterIds: getEffectiveEncounterRecommendedChampions(row, objectiveId).map(champion => champion.id),
    recommendedTags: [...new Set(tags)],
    videos: guideVideos([row.videoUrl, ...row.videos.map(video => video.videoUrl)]),
  };
}

function projectEncounters(binding: LegacyBinding, quest: PlanGuideDefinition, objective?: Objective, locked?: Map<string, string>) {
  const encounters = new Map<string, EncounterGuide>();
  const aliases = new Map<string, string>();
  for (const row of quest.encounters) {
    const id = binding.encounters[row.id];
    if (locked?.has(id) && locked.get(id) !== row.id) continue;
    const projected = { ...projectEncounterAdvice(row, objective?.id), restrictions: restrictions(row) };
    // The base and every unresolved scope require identical advice for all
    // copies, including the distinction between no override and an empty one.
    if (binding.aliases?.[id]) {
      const signature = JSON.stringify([!!getObjectiveRecommendationSet(row, objective?.id), projected]);
      if (aliases.has(id) && aliases.get(id) !== signature) return null;
      aliases.set(id, signature);
    }
    encounters.set(id, projected);
  }
  return Object.fromEntries(encounters);
}

function objectiveRoutes(source: PlanSource, binding: LegacyBinding, objective: Objective) {
  const { endpointEncounterId, routeChoices } = objective;
  const endEncounterId = endpointEncounterId && binding.encounters[endpointEncounterId];
  const required = resolveLegacyChoices(binding, routeChoices.filter(c => c.isLocked));
  const suggested = resolveLegacyChoices(binding, routeChoices.filter(c => !c.isLocked));
  if (!required || !suggested) return null;
  const rules: PlanGuide["rules"] = endEncounterId ? { endEncounterId } : {};
  if (Object.keys(required).length) rules.required = required;
  const recommendations: PlanGuide["recommendations"] = [];
  for (const variant of objective.routeRecommendations) {
    const choices = resolveLegacyChoices(binding, variant.choices);
    if (!choices || !publicText(variant.slug) || !publicText(variant.title)) return null;
    recommendations.push({ slug: variant.slug, title: variant.title, choices });
  }

  // Verify a complete walk is possible for each suggestion, without locking it on normal runs.
  for (const choices of [suggested, ...recommendations.map(r => r.choices)]) {
    if (Object.keys(choices).some(id => Object.hasOwn(required, id) && required[id] !== choices[id])) return null;
    try {
      legalViews(source, { ...rules, required: { ...required, ...choices } });
    } catch (error) {
      if (error instanceof RouteError) return null;
      throw error;
    }
  }
  const recommended = recommendations[0]?.choices ?? suggested;
  if (Object.keys(recommended).length) rules.recommended = recommended;
  return { rules, recommendations };
}

function cap(native: number | null, authored: number | null) {
  if (native === null || authored === null) return native ?? authored;
  return Math.min(native, authored);
}

/** Pure projection for a reviewed, currently public definition. Any ambiguity rejects the whole overlay. */
export function projectPlanGuides(
  source: PlanSource, binding: LegacyBinding, quest: PlanGuideDefinition,
): PlanGuide[] | null {
  if (quest.status !== "VISIBLE" || hasSwapModeConflict(source, quest)) return null;
  const groups = verifyLegacyBinding(binding, quest, source);
  if (!groups) return null;
  const base = basePlanGuide(source);
  const nativeClasses = base.restrictions.requiredClasses;
  if (nativeClasses?.length && quest.requiredClasses.length && !quest.requiredClasses.includes(nativeClasses[0])) {
    return null;
  }
  const encounters = projectEncounters(binding, quest);
  if (!encounters) return null;
  base.teamLimit = cap(source.teamLimit, quest.teamLimit);
  base.unlimitedSwaps = quest.teamLimit === null;
  base.restrictions = { ...restrictions(quest), teamLimit: base.teamLimit };
  if (nativeClasses?.length) base.restrictions.requiredClasses = nativeClasses;
  base.encounters = encounters;
  base.imageUrl = image(quest.bannerUrl);
  base.videoUrl = guideVideoUrl(quest.videoUrl);
  const guides = [base];
  for (const objective of quest.objectives) {
    if (!objective.isVisible) continue;
    const locked = lockedLegacyCopies(binding, groups, objective);
    if (!locked) return null;
    const routes = objectiveRoutes(source, binding, objective);
    const fights = projectEncounters(binding, quest, objective, locked);
    if (!routes || !fights || !objective.id || !publicText(objective.slug) || !publicText(objective.title)) return null;
    const teamLimit = cap(source.teamLimit, objective.teamLimitOverride ?? quest.teamLimit);
    guides.push({
      ...base, ...routes, scopeKey: questObjectiveScopeKey(objective.id),
      title: objective.title, shortTitle: publicText(objective.shortTitle), slug: objective.slug,
      description: publicText(objective.description), imageUrl: image(objective.imageUrl),
      unlimitedSwaps: base.unlimitedSwaps && objective.teamLimitOverride === null,
      teamLimit, restrictions: { ...base.restrictions, teamLimit, objective: restrictions(objective) },
      encounters: fights,
    });
  }
  return guides;
}
