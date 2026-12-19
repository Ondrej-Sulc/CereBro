import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { isBetaEnvironment } from "../deployment-tier";
import type { QuestSelectionRestrictions } from "../player-quest-selection";
import { classicSnapshotKey, decodeClassicSnapshot } from "./classic-snapshot";
import { withCounterStats, type ClassicCounterGuide } from "./counter-stats";
import { reviewedGuideAdvice } from "./guide-advice-bindings";
import { guideHref, publicGuideSlug } from "./guide-href";
import {
  encounterAdviceSelect, guideRestrictionSelect, planGuideSelect, projectEncounterAdvice, publicText,
} from "./guide-projection";
import type { EncounterGuide, GuideAdvice, PlanGuide } from "./guide-types";
import { guideVideoUrl } from "./guide-video";
import { legacyDefinitionDigest } from "./legacy-bindings";
import { legalViews } from "./route-graph";
import type { PlanSource, RouteEncounter } from "./route-types";

/** Display only. A partial guide never binds a player's route, an objective or progress. */
export type AdviceBinding = {
  sourceKey: string;
  sourceVersion: string;
  questPlanId: string;
  definitionDigest: string;
  slug?: string;
  pathIndex?: number;
  /** Reviewed variant IDs at one exact encounter. No global name aliases. */
  defenderPairs?: Record<string, readonly [classicGameId: string, nativeGameId: string]>;
  /** Native scope -> explicitly paired original objective and encounter ID -> placement ID. */
  scopes: Record<string, { objectiveId?: string; placements: Record<string, string> }>;
};

export const adviceSelect = {
  id: true, status: true, title: true, videoUrl: true, ...guideRestrictionSelect,
  routeSections: planGuideSelect.routeSections,
  encounters: { select: {
    ...encounterAdviceSelect, ...guideRestrictionSelect, difficulty: true, defender: { select: { gameId: true } },
  } },
  objectives: { where: { isVisible: true }, select: { id: true, isVisible: true } },
} satisfies Prisma.QuestPlanSelect;
export type AdviceDefinition = Prisma.QuestPlanGetPayload<{ select: typeof adviceSelect }>;

function digest(values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

/** Pin both the original structure and game identities. Edits to advice itself are live. */
export function adviceDefinitionDigest(quest: AdviceDefinition) {
  const identities = [...quest.encounters].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    .map(row => [row.id, row.defender?.gameId?.trim() || null]);
  return digest([legacyDefinitionDigest(quest), identities]);
}

function carriesAdvice(fight: EncounterGuide) {
  return fight.headline || fight.tips || fight.counterIds.length || fight.recommendedTags?.length || fight.videos.length ||
    fight.difficulty === "EASY" || fight.difficulty === "HARD";
}

function publicLabel(raw: string) {
  const label = publicText(raw);
  return label && !/\/\/|www\.|[<>@\p{Cc}]/iu.test(label) ? label : null;
}

/** Project only gameplay tags and their public labels. Classic checks all listed tags. */
function adviceRestrictions(row: AdviceDefinition | AdviceDefinition["encounters"][number]): QuestSelectionRestrictions {
  const { minStarLevel, maxStarLevel, requiredClasses } = row;
  const requiredTags = row.requiredTags.flatMap(tag => {
    const name = publicLabel(tag.name);
    return name ? [{ id: tag.id, name }] : [];
  });
  if (!minStarLevel && !maxStarLevel && !requiredClasses.length && !requiredTags.length) return {};
  return { minStarLevel, maxStarLevel, requiredClasses, requiredTags, requiredTagMode: "ALL" };
}

function projectVariant(
  entry: AdviceBinding, quest: AdviceDefinition, scope: string,
  placements: ReadonlyMap<string, RouteEncounter>, playable: ReadonlySet<number>, source: PlanSource,
): GuideAdvice | null {
  const title = publicLabel(quest.title);
  if (!title) return null;
  const { objectiveId, placements: mapping } = entry.scopes[scope];
  if (scope === "base" ? objectiveId !== undefined :
    !objectiveId || !quest.objectives.some(o => o.id === objectiveId && o.isVisible)) return null;

  const original = new Map(quest.encounters.map(row => [row.id, row]));
  const encounters = new Map<string, EncounterGuide>();
  for (const [oldId, placement] of Object.entries(mapping)) {
    const row = original.get(oldId);
    const target = placements.get(placement);
    if (!row || !target || encounters.has(placement)) return null;
    // Some region representatives and bosses have their own NPC variant. Do not guess by prefix or name.
    const classic = row.defender?.gameId?.trim();
    const pair = entry.defenderPairs?.[oldId];
    if (!classic || !target.gameId ||
        (pair ? pair[0] !== classic || pair[1] !== target.gameId : classic !== target.gameId)) return null;
    // Links have dedicated allowlisted fields. Omit private URLs or mentions in plain-text advice.
    const tips = row.tips && !/https?:\/\/|www\.|discord\.gg\/|@\w/iu.test(row.tips) ? row.tips : null;
    const advice = projectEncounterAdvice({ ...row, tips }, objectiveId);
    encounters.set(placement, {
      ...advice, restrictions: adviceRestrictions(row),
      ...(["EASY", "NORMAL", "HARD"].includes(row.difficulty) && { difficulty: row.difficulty }),
      counterIds: advice.counterIds.filter(id => playable.has(id)),
    });
  }
  const videoUrl = guideVideoUrl(quest.videoUrl);
  const fights = [...encounters].filter(([, fight]) => carriesAdvice(fight) || Object.keys(fight.restrictions).length);
  if (!videoUrl && !fights.length) return null;
  const slug = publicGuideSlug(entry);
  const href = scope === "base" && entry.pathIndex !== undefined &&
    source.examples.some(path => path.index === entry.pathIndex) && guideHref(entry.questPlanId);
  return {
    key: digest([entry.sourceKey, scope, quest.id, objectiveId]), title, videoUrl, encounters: Object.fromEntries(fights),
    restrictions: adviceRestrictions(quest), ...(slug && { slug }), ...(href && { guideHref: href }),
  };
}

/** The snapshot operator and the planner must agree on every published variant. */
export function projectPublishedGuideAdvice(
  source: PlanSource, guides: PlanGuide[], champions: readonly { id: number }[],
  quests: AdviceDefinition[],
) {
  const entries = matchingEntries(source, guides);
  const classic: ClassicCounterGuide[] = [];
  const definitions = new Map(quests.filter(q => q.status === "VISIBLE").map(q => [q.id, q]));
  const playable = new Set(champions.map(champion => champion.id));
  const display = guides.map(guide => {
    const scope = guide.scopeKey;
    // Leave fully authored guides in charge of their own content.
    if ((scope !== "base" && !scope.startsWith("preset:")) || guide.videoUrl ||
        guide.advice?.length || Object.values(guide.encounters).some(carriesAdvice)) return guide;
    const candidates = entries.filter(entry => Object.hasOwn(entry.scopes, scope));
    if (!candidates.length) return guide;
    const { views } = legalViews(source, guide.rules);
    const reachable = new Set(views.flatMap(view => [...view.keys()].flatMap(id => source.nodes[id].encounterIds)));
    const placements = new Map(source.encounters.filter(e => reachable.has(e.id)).map(e => [e.id, e]));
    const advice: GuideAdvice[] = [];
    for (const entry of candidates) {
      const quest = definitions.get(entry.questPlanId);
      if (!quest || candidates.filter(other => other.questPlanId === entry.questPlanId).length !== 1 ||
          adviceDefinitionDigest(quest) !== entry.definitionDigest) continue;
      const variant = projectVariant(entry, quest, scope, placements, playable, source);
      if (!variant) continue;
      advice.push(variant);
      // Classic never published objective picks. Pass only reviewed base placements to
      // the optional aggregate, including mapped fights with no individual tips.
      if (scope === "base") classic.push({
        quest, placements: entry.scopes.base.placements, key: variant.key, definitionDigest: entry.definitionDigest,
      });
    }
    return advice.length ? { ...guide, advice } : guide;
  });
  return { display, classic };
}

function matchingEntries(source: PlanSource, guides: PlanGuide[]) {
  return reviewedGuideAdvice.filter(entry => entry.sourceKey === source.key &&
    entry.sourceVersion === source.version && guides.some(g => Object.hasOwn(entry.scopes, g.scopeKey)));
}

type GuideClient = Pick<Prisma.TransactionClient, "questPlan" | "$queryRaw"> &
  Partial<Pick<Prisma.TransactionClient, "systemConfig">>;

function betaPreviewEnabled() {
  // An explicit production tier takes priority over a conflicting branch or preview flag.
  const tiers = [process.env.APP_ENV, process.env.NEXT_PUBLIC_APP_ENV, process.env.VERCEL_ENV];
  return process.env.NEXT_PUBLIC_DEPLOYMENT_TIER === "beta" && isBetaEnvironment() &&
    process.env.RAILWAY_ENVIRONMENT_NAME === "beta" &&
    process.env.RAILWAY_GIT_BRANCH !== "main" && !tiers.some(tier => /^prod(uction)?$/i.test(tier?.trim() ?? ""));
}

/** Render-time only, after authentication, route and run validation. Public content is never cached
 * across requests or used in the migration, save, rule or sharing code paths. */
export async function loadGuideAdvice(
  source: PlanSource, guides: PlanGuide[], champions: readonly { id: number; gameId?: string | null }[],
  db?: GuideClient,
): Promise<PlanGuide[]> {
  const client = db ?? (await import("../prisma")).prisma;
  let published;
  try {
    const ids = [...new Set(matchingEntries(source, guides).map(entry => entry.questPlanId))];
    const quests = ids.length ? await client.questPlan.findMany({
      where: { status: "VISIBLE", id: { in: ids } }, select: adviceSelect,
    }) : [];
    published = projectPublishedGuideAdvice(source, guides, champions, quests);
  } catch {
    // The main planner remains usable if this optional read fails. Never log query arguments or row contents.
    console.warn("Explorer guide advice could not be loaded.");
    return guides;
  }
  const { display, classic } = published;
  let snapshot = null;
  if (classic.length && betaPreviewEnabled() && client.systemConfig) {
    try {
      const row = await client.systemConfig.findUnique({
        where: { key: classicSnapshotKey(source.key) }, select: { value: true },
      });
      if (row) snapshot = decodeClassicSnapshot(row.value, source, classic, champions);
    } catch {
      console.warn("Explorer Classic preview could not be loaded.");
    }
  }
  let live = display;
  try {
    live = await withCounterStats(client, source, display, classic);
  } catch {
    console.warn("Explorer counter statistics could not be loaded.");
  }
  if (!snapshot) return live;
  // Replace only whole fights, never combine counts or flags from two populations.
  const { variants } = snapshot;
  return live.map(guide => guide.scopeKey !== "base" ? guide : {
    ...guide, advice: guide.advice?.map(variant => ({
      ...variant, counterStats: { ...variant.counterStats, ...variants[variant.key] },
    })),
  });
}
