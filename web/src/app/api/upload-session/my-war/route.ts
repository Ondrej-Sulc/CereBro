import { NextResponse } from "next/server";
import { briefingSchema } from "@cerebro/core/domain/war-briefing";
import { canViewFightRecording, getFightRecordings } from "@cerebro/core/domain/war-recordings";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { uploadFormData } from "@/lib/api/upload-form";
import { prisma } from "@/lib/prisma";
import { withRouteContext } from "@/lib/with-request-context";
import { recordingKey } from "@/lib/youtube";

const video = { select: { id: true, url: true, description: true, status: true, visibility: true, submittedById: true } } as const;

export const POST = withRouteContext(async (request: Request) => {
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer?.allianceId) return NextResponse.json({ error: "Sign in with your alliance profile." }, { status: 401 });
  const warId = new URL(request.url).searchParams.get("warId");
  if (!warId) return NextResponse.json({ error: "Choose a war first." }, { status: 400 });

  // Resolve the current profile on every form open, including refresh. A Discord
  // session can read live assignments, but My War must only prefill published ones.
  const { id: playerId, allianceId } = viewer;
  const war = await prisma.war.findFirst({
    where: { id: warId, allianceId, status: "PLANNING", briefings: { some: { playerId } } },
    select: {
      briefings: { where: { playerId }, orderBy: { battlegroup: "asc" }, select: { battlegroup: true, snapshot: true } },
      fights: {
        where: { playerId },
        select: {
          id: true, battlegroup: true, nodeId: true, attackerId: true, defenderId: true, death: true,
          attemptNumber: true, attemptCount: true, contribution: true, attemptRevision: true,
          prefightChampions: { select: { championId: true } },
          video, recordings: { select: { position: true, video } },
        },
      },
    },
  });
  const current = new Map(war?.fights.map(f => [f.id, f]));
  const fights = [];
  for (const { battlegroup, snapshot } of war?.briefings ?? []) {
    const plan = briefingSchema.parse(snapshot);
    for (const f of plan.fights) {
      if (!f.attackerId || !f.defenderId) continue;
      const live = current.get(f.id);
      if (!live || live.battlegroup !== battlegroup || live.nodeId !== f.nodeId ||
          live.attackerId !== f.attackerId || live.defenderId !== f.defenderId ||
          live.prefightChampions.length !== f.prefights.length ||
          live.prefightChampions.some(p => !f.prefights.some(pf => pf.championId === p.championId))) {
        return NextResponse.json({ error: "Assignments have changed. Ask your planner to republish before adding videos." }, { status: 409 });
      }
      fights.push({
        id: f.id, battlegroup, nodeId: f.nodeId, attackerId: f.attackerId, defenderId: f.defenderId, death: live.death,
        attemptNumber: live.attemptNumber, attemptCount: live.attemptCount, contribution: live.contribution, attemptRevision: live.attemptRevision,
        war: { season: plan.season, warNumber: plan.warNumber, warTier: plan.tier, mapType: plan.mapType },
        player: { id: playerId }, prefightChampions: f.prefights.map(p => ({ id: p.championId })),
        existingRecordings: getFightRecordings(live)
          .filter(v => canViewFightRecording(v, allianceId, viewer))
          .map(({ id, description, url }) => ({ id, description, key: url ? recordingKey(url) : null })),
      });
    }
  }
  if (!fights.length) return NextResponse.json({ error: "No published fights are available for this profile." }, { status: 404 });

  const user = { id: playerId, allianceId };
  return NextResponse.json({ fights, user, ...await uploadFormData(user) }, { headers: { "Cache-Control": "no-store" } });
});
