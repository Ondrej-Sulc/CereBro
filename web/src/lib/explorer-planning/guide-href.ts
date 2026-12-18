import type { AdviceBinding } from "./guide-advice";
import { reviewedGuideAdvice } from "./guide-advice-bindings";

/** Only public variant labels may appear in URLs. A classic ID is never a fallback. */
export function publicGuideSlug(entry: AdviceBinding) {
  return entry.slug === "hero" || entry.slug === "villain" ? entry.slug : undefined;
}

/** Server-side shortcut from a currently visible classic plan. The map independently
 * rechecks its version and current publication. This link always starts a fresh draft. */
export function guideHref(questPlanId: string): string | null {
  const matches = reviewedGuideAdvice.filter(entry => entry.questPlanId === questPlanId && entry.scopes.base &&
    entry.scopes.base.objectiveId === undefined);
  if (matches.length !== 1) return null;
  const [entry] = matches;
  const questId = /^quest:([a-z0-9_-]+)$/i.exec(entry.sourceKey)?.[1];
  const slug = publicGuideSlug(entry);
  if (!questId || (entry.slug !== undefined && !slug)) return null;
  if (reviewedGuideAdvice.some(other => other !== entry && other.sourceKey === entry.sourceKey &&
      other.scopes.base && publicGuideSlug(other) === slug)) return null;
  const query = new URLSearchParams({ plan: "1" });
  if (entry.pathIndex !== undefined) {
    if (!Number.isSafeInteger(entry.pathIndex) || entry.pathIndex < 0) return null;
    query.set("path", String(entry.pathIndex));
  }
  if (slug) query.set("guide", slug);
  return "/quests/" + questId + "?" + query;
}
