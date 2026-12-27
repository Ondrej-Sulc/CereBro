import { Suspense } from "react";
import { cookies, headers } from "next/headers";
import { auth } from "@/auth";
import {
  collectionPreferenceCookie,
  resolveCollectionView,
  rosterOwnershipPreferenceCookie,
} from "@/lib/collection-view";
import { CollectionScreen } from "@/components/collections/collection-navigation";
import { loadRosterCollection } from "@/lib/data/roster-collection";
import { getUserPlayerWithAlliance, getUserProfiles } from "@/lib/auth-helpers";
import { RosterView } from "../profile/roster/roster-view";
import { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { readCollectives } from "@/lib/strongest-team/settings";
import type { Champion } from "@/types/champion";
import type { PrestigeInsightTab } from "../profile/roster/types";
import { loadRosterPrestigeInsightSnapshot } from "@/lib/roster-recommendation-service";
import { normalizeGlobalPrestigeListOptions } from "@/lib/global-prestige-list";
import { createMcocPrestigeProjector } from "@/lib/mcoc-prestige";
import { isChampionObtainableAs } from "@/lib/champion-obtainable";

export const metadata: Metadata = {
  title: "Champions | CereBro",
  description: "Manage and view your MCOC champions.",
};

type RosterPageProps = {
  searchParams: Promise<{
    view?: string;
    targetRank?: string;
    sigBudget?: string;
    rankClassFilter?: string;
    sigClassFilter?: string;
    rankSagaFilter?: string;
    sigSagaFilter?: string;
    limit?: string;
    insights?: string;
    sigAwakenedOnly?: string;
    insightsTab?: string;
    globalRarity?: string;
    globalRank?: string;
    globalSig?: string;
    globalAscension?: string;
    globalClassFilter?: string;
    globalOwnership?: string;
    globalSaga?: string;
    globalSearch?: string;
    globalLimit?: string;
  }>;
};

export default async function RosterPage(props: RosterPageProps) {
  const searchParams = await props.searchParams;
  // Reset the loading boundary when switching collections on the same route.
  // Filter and insight changes keep the current content on screen.
  const personal = searchParams.view === "personal";
  return (
    <Suspense key={searchParams.view ?? "default"} fallback={<CollectionLoading personal={personal} />}>
      <RosterContent searchParams={searchParams} />
    </Suspense>
  );
}

function CollectionLoading({ personal }: { personal: boolean }) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6 sm:pt-7 lg:px-8" role="status">
      <div className="flex items-center gap-3 text-[28px] font-bold tracking-tight text-white sm:text-4xl">
        {personal ? "My Roster" : "Champions"}
        <span className="size-4 rounded-full border-2 border-violet-400 border-t-transparent motion-safe:animate-spin" aria-hidden="true" />
      </div>
      <p className="mt-2 text-sm text-slate-400">{personal ? "Loading your roster…" : "Loading champions…"}</p>
      <div aria-hidden="true" className="mt-6 motion-safe:animate-pulse">
        <div className="mb-5 h-11 rounded-lg bg-slate-800/60" />
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-9">
          {Array.from({ length: 18 }, (_, i) => (
            <div key={i} className="aspect-[4/5] rounded-lg border border-slate-800/70 bg-slate-900" />
          ))}
        </div>
      </div>
    </div>
  );
}

async function RosterContent({ searchParams }: { searchParams: Awaited<RosterPageProps["searchParams"]> }) {
  const [player, preferences] = await Promise.all([getUserPlayerWithAlliance(), cookies()]);
  const view = resolveCollectionView(
    searchParams.view,
    preferences.get(collectionPreferenceCookie("champions"))?.value,
    !!player,
  );
  const screen = {
    section: "champions" as const,
    view,
    profileId: player?.id ?? "guest",
    signedIn: !!player || !!(await auth())?.user,
    canUsePersonal: !!player,
  };

  if (!player || view === "catalog") {
    const { allChampions, tags, abilityCategories, abilities, immunities } =
      await loadRosterCollection();
    const catalogPrestigeByChampionId =
      await loadPublicCatalogPrestigeByChampionId(allChampions);
    const initialGlobalPrestigeOptions = normalizeGlobalPrestigeListOptions(
      {},
      { targetRank: 3 },
    );

    return (
      <CollectionScreen key={`catalog:${screen.profileId}`} {...screen}>
        <div className="w-full p-4 sm:p-8">
          <RosterView
            key="public-champions"
            variant="champions"
            initialRoster={[]}
            allChampions={allChampions}
            player={null}
            profiles={[]}
            top30Average={0}
            top30Cutoff={0}
            prestigeMap={{}}
            catalogPrestigeByChampionId={catalogPrestigeByChampionId}
            recommendations={[]}
            sigRecommendations={[]}
            potentialRecommendations={[]}
            simulationTargetRank={3}
            initialSigBudget={0}
            initialRankClassFilter={[]}
            initialSigClassFilter={[]}
            initialRankSagaFilter={false}
            initialSigSagaFilter={false}
            initialSigAwakenedOnly={false}
            initialTags={tags}
            initialAbilityCategories={abilityCategories}
            initialAbilities={abilities}
            initialImmunities={immunities}
            initialLimit={5}
            initialShowInsights={false}
            initialInsightTab="potential"
            initialGlobalPrestigeOptions={initialGlobalPrestigeOptions}
            canEdit={false}
            canManageAttackReservations={false}
          />
        </div>
      </CollectionScreen>
    );
  }

  const [profiles, catalogData, attackPreferences, collectives] = await Promise.all([
    getUserProfiles(),
    loadRosterCollection({ id: player.id, canManageAttackReservations: true }),
    prisma.playerAttackPreference.findMany({ where: { playerId: player.id }, select: { championId: true } }),
    prisma.playerCollectiveSettings.findUnique({ where: { playerId: player.id } }),
  ]);
  const { roster, allChampions, tags, abilityCategories, abilities, immunities } = catalogData;

  const {
    options: insightOptions,
    insights: {
      prestigeMap,
      teamRatingMap,
      recommendations,
      sigRecommendations,
      potentialRecommendations,
      top30Average,
      top30Cutoff,
    },
  } = await loadRosterPrestigeInsightSnapshot(roster, searchParams);
  const initialGlobalPrestigeOptions = normalizeGlobalPrestigeListOptions(
    searchParams,
    {
      targetRank: insightOptions.targetRank,
    },
  );
  const showInsights = searchParams.insights === "true";
  const initialInsightTab = normalizePrestigeInsightTab(
    searchParams.insightsTab,
  );

  const reqHeaders = await headers();
  const host = reqHeaders.get("host") ?? "localhost:3000";
  const protocol = reqHeaders.get("x-forwarded-proto") ?? "http";
  const shareUrl = `${protocol}://${host}/player/${player.id}/roster`;

  return (
    <CollectionScreen key={`personal:${screen.profileId}`} {...screen}>
      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-5 sm:px-6 sm:pt-7 lg:px-8">
        <RosterView
          key={player.id}
          initialRoster={roster}
          initialAttackPreferences={attackPreferences.map(preference => preference.championId)}
          initialCollectives={readCollectives(collectives)}
          allChampions={allChampions}
          player={player}
          profiles={profiles}
          shareUrl={shareUrl}
          top30Average={top30Average || player.championPrestige || 0}
          top30Cutoff={top30Cutoff}
          prestigeMap={prestigeMap}
          teamRatingMap={teamRatingMap}
          recommendations={recommendations}
          sigRecommendations={sigRecommendations}
          potentialRecommendations={potentialRecommendations}
          simulationTargetRank={insightOptions.targetRank}
          initialSigBudget={insightOptions.sigBudget}
          initialRankClassFilter={insightOptions.rankClassFilter}
          initialSigClassFilter={insightOptions.sigClassFilter}
          initialRankSagaFilter={insightOptions.rankSagaFilter}
          initialSigSagaFilter={insightOptions.sigSagaFilter}
          initialSigAwakenedOnly={insightOptions.sigAwakenedOnly ?? false}
          initialTags={tags}
          initialAbilityCategories={abilityCategories}
          initialAbilities={abilities}
          initialImmunities={immunities}
          initialLimit={insightOptions.limit ?? 5}
          initialShowUnowned={preferences.get(rosterOwnershipPreferenceCookie(player.id))?.value !== "false"}
          initialShowInsights={showInsights}
          initialStrongestTeam={searchParams.insights === "team"}
          initialCoverage={searchParams.insights === "coverage"}
          initialInsightTab={initialInsightTab}
          initialGlobalPrestigeOptions={initialGlobalPrestigeOptions}
          canManageAttackReservations={true}
        />
      </div>
    </CollectionScreen>
  );
}

function normalizePrestigeInsightTab(
  value: string | undefined,
): PrestigeInsightTab {
  if (value === "rank" || value === "sig" || value === "global") return value;
  return "potential";
}

async function loadPublicCatalogPrestigeByChampionId(
  allChampions: Champion[],
): Promise<Record<number, number>> {
  const prestigeRows = await prisma.championPrestige.findMany({
    where: {
      rarity: 7,
      rank: 3,
      sig: { in: [0, 1, 200] },
    },
    select: {
      championId: true,
      rarity: true,
      rank: true,
      sig: true,
      prestige: true,
    },
  });
  const projector = createMcocPrestigeProjector(prestigeRows);
  const prestigeByChampionId: Record<number, number> = {};

  for (const champion of allChampions) {
    if (champion.isPlayable === false || !isChampionObtainableAs(champion, 7)) continue;

    const prestige = projector.project({
      championId: champion.id,
      rarity: 7,
      rank: 3,
      sigLevel: 200,
      ascensionLevel: 0,
    });
    if (prestige > 0) prestigeByChampionId[champion.id] = prestige;
  }

  return prestigeByChampionId;
}
