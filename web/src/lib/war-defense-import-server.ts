import { Prisma } from "@prisma/client";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import {
  analyzeWarDefenseScreenshots,
  prepareWarDefensePortrait,
  type WarDefensePortraitReference,
} from "@cerebro/core/services/warDefenseScreenshotService";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import type { UserPlayerWithAlliance } from "@/lib/auth-helpers";
import { readBoundedBody } from "@/lib/bounded-request";
import { getFromCache } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { getWarDefenseImportAccess } from "@/lib/war-defense-import-access";
import type { WarDefenseImportPreview, WarDefenseImportSelection } from "@/lib/war-defense-import";

type Actor = Pick<UserPlayerWithAlliance, "id" | "allianceId" | "isBotAdmin" | "isOfficer" | "isPlanner">;
type ImportTarget = { warId: string; battlegroup: number };
const allowedNodes = new Set(getWarMapNodeNumbers("STANDARD"));
const trialUsedMessage = "Your alliance has used its free war. Meet the monthly support goal to import defenders for this war.";

export class WarDefenseImportError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export function requireImportPlanner(actor: Actor) {
  if ((!actor.allianceId && !actor.isBotAdmin) || !canPlanAllianceWar(actor, actor.isBotAdmin)) {
    throw new WarDefenseImportError("Only alliance planners, officers, and bot admins can import enemy defenders.", 403);
  }
}

export async function checkImportTarget(
  db: Pick<Prisma.TransactionClient, "war" | "supportDonation" | "warDefenseImportTrial">,
  actor: Actor,
  warId: string,
) {
  requireImportPlanner(actor);
  const war = await db.war.findUnique({
    where: { id: warId },
    select: { allianceId: true, status: true, mapType: true },
  });
  if (!war || (!actor.isBotAdmin && war.allianceId !== actor.allianceId)) {
    throw new WarDefenseImportError("War plan not found.", 404);
  }
  if (war.status !== "PLANNING" || war.mapType !== "STANDARD") {
    throw new WarDefenseImportError("Screenshot import is available for standard maps with an open war plan.", 409);
  }
  const { allianceId } = war;
  const access = await getWarDefenseImportAccess(allianceId, warId, db, actor.isOfficer ? actor.allianceId : null);
  if (access.mode === "locked") throw new WarDefenseImportError(trialUsedMessage, 403);
  return { allianceId, ...access };
}

export async function startWarDefenseImportTrial(actor: Actor, warId: string) {
  const access = await checkImportTarget(prisma, actor, warId);
  if (access.mode !== "trial_available") return { mode: access.mode, started: false };

  const { allianceId } = access;
  const { count } = await prisma.warDefenseImportTrial.createMany({
    data: { allianceId, warId },
    skipDuplicates: true,
  });
  if (count === 1) return { mode: "trial_active", started: true } as const;

  // Another scanner may have claimed this alliance's free war.
  const current = await checkImportTarget(prisma, actor, warId);
  if (current.mode === "trial_available") {
    throw new WarDefenseImportError("The free war could not be started. Scan again to retry.", 409);
  }
  return { mode: current.mode, started: false };
}

async function loadCatalogPortraits() {
  return getFromCache("war-defense-screenshot-portraits", 600, async () => {
    const champions = await prisma.champion.findMany({
      where: { isPlayable: true },
      select: { id: true, images: true, class: true },
      orderBy: { id: "asc" },
    });
    const references: WarDefensePortraitReference[] = [];
    const deadline = AbortSignal.timeout(20_000);
    for (let offset = 0; offset < champions.length && !deadline.aborted; offset += 16) {
      const batch = await Promise.allSettled(champions.slice(offset, offset + 16).map(async champion => {
        const { images } = champion;
        const fields = images && typeof images === "object" && !Array.isArray(images) ? images : {};
        const url = fields.p_128 || fields.full_primary;
        if (typeof url !== "string" || !url.startsWith("https://")) return null;
        const portrait = await getFromCache(`war-defense-portrait-${champion.id}-${url}`, 3600, async () => {
          const signal = AbortSignal.any([deadline, AbortSignal.timeout(5000)]);
          const response = await fetch(url, { signal, redirect: "error", cache: "no-store" });
          if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
          const bytes = await readBoundedBody(response, 2 * 1024 * 1024);
          return prepareWarDefensePortrait(String(champion.id), Buffer.from(bytes));
        }, reference => reference !== null);
        return portrait ? { ...portrait, championClass: champion.class } : null;
      }));
      references.push(...batch.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []));
    }

    if (references.length < 2) throw new WarDefenseImportError("The champion portrait catalog is unavailable. Try again shortly.", 503);
    return { references, missing: champions.length - references.length };
  }, result => result.missing === 0);
}

function getTargetFights(db: Pick<Prisma.TransactionClient, "warFight">, { warId, battlegroup }: ImportTarget, nodes: number[]) {
  return db.warFight.findMany({
    where: { warId, battlegroup, node: { nodeNumber: { in: nodes } } },
    select: { id: true, defenderId: true, node: { select: { nodeNumber: true } } },
  });
}

let scanning = false;
export async function previewWarDefenseImport(
  actor: Actor, target: ImportTarget, images: Buffer[],
): Promise<WarDefenseImportPreview> {
  if (scanning) throw new WarDefenseImportError("Another batch is being scanned. Try again in a moment.", 429);
  scanning = true;
  try {
    const { references, missing } = await loadCatalogPortraits();
    const analysis = await analyzeWarDefenseScreenshots(images, references, { includeEvidence: true });
    const detected = analysis.nodes.filter(row => row.status !== "missing");
    const fights = await getTargetFights(prisma, target, [...allowedNodes]);
    const fightsByNode = new Map<number, typeof fights>();
    for (const fight of fights) {
      const number = fight.node.nodeNumber;
      const group = fightsByNode.get(number) ?? [];
      group.push(fight);
      fightsByNode.set(number, group);
    }
    return {
      profileId: actor.id,
      emptyNodes: analysis.nodes.flatMap(({ node, status }) => {
        const group = fightsByNode.get(node);
        return status === "missing" && (!group || (group.length === 1 && group[0].defenderId === null)) ? [node] : [];
      }),
      rows: detected.map(row => {
        const atNode = fightsByNode.get(row.node) ?? [];
        return {
          node: row.node,
          suggestedDefenderId: row.candidate ? Number(row.candidate.reference) : null,
          currentDefenderId: atNode[0]?.defenderId ?? null,
          review: row.status === "review" || row.nodeNeedsReview || missing > 0,
          nodeNeedsReview: row.nodeNeedsReview,
          championNeedsReview: row.status === "review" || missing > 0,
          ambiguousFight: atNode.length > 1,
          evidence: row.evidence,
          badgeEvidence: row.badgeEvidence,
          screenshot: row.screenshot ?? undefined,
        };
      }),
      missingCount: analysis.nodes.length - detected.length,
      unreadCount: analysis.readings.filter(reading => reading.node === null).length,
      unavailablePortraits: missing,
    };
  } finally {
    scanning = false;
  }
}

export async function saveWarDefenseImport(actor: Actor, target: ImportTarget, selections: WarDefenseImportSelection[]) {
  const numbers = selections.map(row => row.node);
  if (new Set(numbers).size !== numbers.length || numbers.some(node => !allowedNodes.has(node))) {
    throw new WarDefenseImportError("Select each standard map node once.", 400);
  }

  try {
    return await prisma.$transaction(async tx => {
      const access = await checkImportTarget(tx, actor, target.warId);
      if (access.mode === "trial_available") {
        throw new WarDefenseImportError("Scan screenshots to start your alliance's free war before saving.", 409);
      }
      const defenderIds = [...new Set(selections.map(row => row.defenderId))];
      const [nodes, fights, champions] = await Promise.all([
        tx.warNode.findMany({ where: { nodeNumber: { in: numbers } }, select: { nodeNumber: true, id: true } }),
        getTargetFights(tx, target, numbers),
        tx.champion.count({ where: { id: { in: defenderIds }, isPlayable: true } }),
      ]);
      if (nodes.length !== selections.length || champions !== defenderIds.length) {
        throw new WarDefenseImportError("One of the selected nodes or champions is unavailable.", 400);
      }

      const creates: Prisma.WarFightCreateManyInput[] = [];
      let updated = 0;
      for (const selection of selections) {
        const { node, defenderId, expectedDefenderId } = selection;
        const atNode = fights.filter(fight => fight.node.nodeNumber === node);
        if (atNode.length > 1) {
          throw new WarDefenseImportError(`Node ${node} has multiple fights. Edit its defender from the map.`, 409);
        }
        const [fight] = atNode;
        if (fight?.defenderId === defenderId) continue;

        const conflict = () => new WarDefenseImportError(`The defender on node ${node} changed. Scan again to review the current plan.`, 409);
        if ((fight?.defenderId ?? null) !== expectedDefenderId) throw conflict();
        if (fight) {
          const result = await tx.warFight.updateMany({
            where: { id: fight.id, defenderId: expectedDefenderId, attemptCount: 1 },
            data: { defenderId },
          });
          if (result.count !== 1) throw conflict();
          updated++;
        } else {
          const nodeId = nodes.find(row => row.nodeNumber === node)!.id;
          creates.push({ ...target, nodeId, defenderId });
        }
      }
      const created = creates.length ? (await tx.warFight.createMany({ data: creates })).count : 0;
      const changed = updated + created;
      return {
        mode: access.mode,
        changed,
        trialFunding: changed > 0 && access.mode === "trial_active" ? access.trialFunding : undefined,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new WarDefenseImportError("The plan changed while saving. Scan again to review the current defenders.", 409);
    }
    throw error;
  }
}
