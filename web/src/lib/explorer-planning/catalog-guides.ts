import type { Prisma } from "@prisma/client";
import { reviewedGuideAdvice } from "./guide-advice-bindings";
import { guideHref } from "./guide-href";
import { loadPlanSource } from "./source";

// Only the reviewed, immutable map data is reusable. Recheck publication and
// advice on each visit so a withdrawn guide disappears from the catalog too.
const sources = new Map<string, ReturnType<typeof loadPlanSource>>();
function catalogSource(questId: string) {
  const cached = sources.get(questId);
  if (cached) return cached;
  const source = loadPlanSource({ kind: "quest", questId }, { portraits: false }).catch(() => {
    sources.delete(questId);
    return null;
  });
  sources.set(questId, source);
  return source;
}

export async function catalogGuideLinks(
  quests: readonly { id: string }[],
  db?: Pick<Prisma.TransactionClient, "questPlan">,
): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  const visible = new Set(quests.map(q => "quest:" + q.id));
  const entries = reviewedGuideAdvice.filter(e => visible.has(e.sourceKey) && e.scopes.base);
  if (!entries.length) return links;

  try {
    const { adviceSelect, projectPublishedGuideAdvice } = await import("./guide-advice");
    const { basePlanGuide } = await import("./guide-rules");
    const client = db ?? (await import("../prisma")).prisma;
    const definitions = await client.questPlan.findMany({
      where: { status: "VISIBLE", id: { in: entries.map(e => e.questPlanId) } },
      select: adviceSelect,
    });
    const ids = new Set(definitions.map(q => q.id));
    const candidates = entries.filter(e => ids.has(e.questPlanId));
    const questIds = new Set(candidates.map(e => e.sourceKey.slice("quest:".length)));
    await Promise.all([...questIds].map(async questId => {
      const source = await catalogSource(questId);
      if (!source) return;
      const variants = definitions.filter(q => candidates.some(e => e.sourceKey === source.key && e.questPlanId === q.id));
      // Base recommendations in adviceSelect already exclude non-playable champions.
      const playable = variants.flatMap(q => q.encounters.flatMap(e => e.recommendedChampions));
      const { classic } = projectPublishedGuideAdvice(source, [basePlanGuide(source)], playable, variants);
      for (const { quest } of classic) {
        const href = guideHref(quest.id);
        if (href) {
          links.set(questId, href);
          break;
        }
      }
    }));
  } catch {
    console.warn("Quest catalog guides could not be loaded.");
  }
  return links;
}
