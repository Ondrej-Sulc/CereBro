import { notFound, redirect } from "next/navigation";
import { projectQuestSource, projectTowerSource } from "@/lib/explorer-planning/graph";
import { loadGuideAdvice } from "@/lib/explorer-planning/guide-advice";
import { loadPlanGuides } from "@/lib/explorer-planning/guides";
import { getMyExplorerRunSnapshot, getRunWorkspace } from "@/lib/explorer-quest-runs/server";
import { sameSource } from "@/lib/explorer-quest-runs/state";
import type { QuestSummary } from "@cerebro/core/domain/game-quests";
import type { TowerBlockView, TowerModifierView } from "@/lib/game-towers";
import { addressedGuide, type PlanLocation } from "./run-draft";
import type { MapScene, TowerScene } from "./scene";
import { PlanScreen } from "./plan-screen";

type PlanPageProps = {
  data: { kind:"quest"; quest:QuestSummary; scene:MapScene } | { kind:"tower"; view:TowerBlockView };
  params: Record<string, string | string[] | undefined>;
};

function towerScene(view: TowerBlockView): TowerScene {
  // Do not ship the raw tower payload, costs or reward records with the run.
  const compact = ({ id, name, description, iconKey, definitionHref, quantity, sourceScope, condition, persistence }: TowerModifierView) =>
    ({ id, name, description, iconKey, definitionHref, quantity, sourceScope, condition, persistence });
  return {
    kind: "tower", blockModifiers:[...view.topBlockModifiers, ...view.blockModifiers].map(compact),
    floors: view.floors.map(floor => ({ floorNumber:floor.floorNumber, modifiers:[...floor.topModifiers,...floor.modifiers].map(compact) })),
  };
}

/** Loaded only for an explicit planning request, never just to browse a map. */
export async function planPage({ data, params }: PlanPageProps) {
  const location: PlanLocation = {};
  for (const key of ["run","share","legacy","objective","fight","node","region","path","resume"] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value || value.length > 512) notFound();
    location[key] = value;
  }
  const source = data.kind === "tower" ? projectTowerSource(data.view)
    : projectQuestSource(data.quest, data.scene.map, data.scene.portraits, data.scene.regions);
  const workspace = await getRunWorkspace(source, { run:location.run, share:location.share, legacy:location.legacy });
  if (!workspace) {
    if (location.run && !location.share && !location.legacy) {
      const snapshot = await getMyExplorerRunSnapshot(location.run);
      if (snapshot && sameSource(snapshot.ref,source.ref)) {
        redirect("/planning/quests/saved/" + encodeURIComponent(snapshot.id));
      }
    }
    notFound();
  }
  const guides = await loadPlanGuides(source);
  const guide = addressedGuide(guides, location.objective, workspace.run);
  if (!guide) notFound();
  const displayGuides = await loadGuideAdvice(source, workspace.readOnly ? [guide] : guides, workspace.champions);
  // This public hint must never resolve a run or override an objective.
  const slug = params.guide;
  const advice = displayGuides.find(option => option.scopeKey === guide.scopeKey)?.advice;
  if (typeof slug === "string" && advice?.filter(option => option.slug === slug).length === 1) {
    location.guide = slug;
  }
  const scene = data.kind === "tower" ? towerScene(data.view) : data.scene;
  // A new revision of the same run must preserve sibling drafts and an open
  // share dialog. Public links have redacted run IDs, so include their address.
  return <PlanScreen key={[source.key, source.version, workspace.profileId, workspace.run?.id,
    guide.scopeKey, location.share, location.legacy, location.resume].join("/")}
    scene={scene} source={source} workspace={workspace} guides={displayGuides}
    location={location} scopeKey={guide.scopeKey} />;
}
