import type { Prisma } from "@prisma/client";
import { loadNecropolisChallenges, supportsNecropolisChallenges } from "./guide-necropolis";
import { planGuideSelect, projectPlanGuides } from "./guide-projection";
import { basePlanGuide, enforcedRules } from "./guide-rules";
import type { PlanGuide } from "./guide-types";
import { getLegacyBinding, type LegacyBinding } from "./legacy-bindings";
import type { PlanSource } from "./route-types";

export { planGuideSelect, projectPlanGuides, type PlanGuideDefinition } from "./guide-projection";

type GuideDb = Pick<Prisma.TransactionClient, "questPlan" | "tag">;

// Only suppress an equivalent picker card. An old run still resolves its original immutable scope,
// and the built-in guide never inherits editorial content or a different set of restrictions.
export function combinePlanGuides(published: PlanGuide[], presets: PlanGuide[]) {
  const hidden = new Set<string>();
  const guides = published.map(guide => {
    if (guide.scopeKey === "base") return guide;
    const preset = presets.find(p => p.slug === guide.slug || p.title === guide.title);
    if (!preset) return guide;
    if (enforcedRules(guide) === enforcedRules(preset)) {
      hidden.add(preset.scopeKey);
      return guide;
    }
    return { ...guide, title: guide.title + " (Guide)", shortTitle: (guide.shortTitle || guide.title) + " (Guide)" };
  });
  return [...guides, ...presets.map(guide => hidden.has(guide.scopeKey) ? { ...guide, hiddenFromPicker: true } : guide)];
}

/** Explicit port path. A rejected or unpublished binding must never look like a successful base import. */
export async function loadBoundPlanGuides(
  source: PlanSource, binding: LegacyBinding, db: Pick<GuideDb, "questPlan">,
): Promise<PlanGuide[] | null> {
  if (!getLegacyBinding(source, [{ ref: source.ref, binding }])) return null;
  const quest = await db.questPlan.findFirst({
    where: { id: binding.questPlanId, status: "VISIBLE" }, select: planGuideSelect,
  });
  return quest && projectPlanGuides(source, binding, quest);
}

/** Server-only. Public requests cannot choose a binding, status or fixture. */
export async function loadPlanGuides(
  source: PlanSource, options: { db?: GuideDb } = {},
): Promise<PlanGuide[]> {
  const binding = getLegacyBinding(source);
  const withChallenges = supportsNecropolisChallenges(source);
  if (!binding && !withChallenges) return [basePlanGuide(source)];
  const db = options.db ?? (await import("../prisma")).prisma;
  const published = binding ? await loadBoundPlanGuides(source, binding, db) : null;
  const guides = published ?? [basePlanGuide(source)];
  if (!withChallenges) return guides;
  const challenges = await loadNecropolisChallenges(source, db);
  return combinePlanGuides(guides, challenges);
}
