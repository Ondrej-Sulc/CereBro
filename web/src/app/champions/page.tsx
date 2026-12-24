import { cookies, headers } from "next/headers";
import { auth } from "@/auth";
import {
  collectionPreferenceCookie,
  resolveCollectionView,
  rosterOwnershipPreferenceCookie,
} from "@/lib/collection-view";
import { CollectionScreen } from "@/components/collections/collection-navigation";
import { getCachedAllChampions } from "@/lib/data/champions";
import {
  attachResistances,
  getResistanceIndex,
} from "@/lib/data/champion-resistances";
import { rosterKitOptions } from "@/lib/roster-kit-options";
import { getUserPlayerWithAlliance, getUserProfiles } from "@/lib/auth-helpers";
import { RosterView } from "../profile/roster/roster-view";
import { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { Champion, ChampionImages } from "@/types/champion";
import {
  PrestigeInsightTab,
  ProfileRosterEntry,
} from "../profile/roster/types";
import { loadRosterPrestigeInsightSnapshot } from "@/lib/roster-recommendation-service";
import { normalizeGlobalPrestigeListOptions } from "@/lib/global-prestige-list";
import { createMcocPrestigeProjector } from "@/lib/mcoc-prestige";
import { isChampionObtainableAs } from "@/lib/champion-obtainable";
import { withChampionAscensionEligibility, withChampionAscensionLimits } from "@/lib/champion-ascension-payload";
import { normalizeRosterAscensionState } from "@cerebro/core/domain/roster-ascension-state";

export const metadata: Metadata = {
  title: "Champions | CereBro",
  description: "Manage and view your MCOC champions.",
};

export default async function RosterPage(props: {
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
}) {
  const searchParams = await props.searchParams;
  const player = await getUserPlayerWithAlliance();
  const session = await auth();
  const preferences = await cookies();
  const view = resolveCollectionView(
    searchParams.view,
    preferences.get(collectionPreferenceCookie("champions"))?.value,
    !!player,
  );
  const screen = {
    section: "champions" as const,
    view,
    profileId: player?.id ?? "guest",
    signedIn: !!session?.user,
    canUsePersonal: !!player,
  };

  if (!player || view === "catalog") {
    const { allChampions, tags, abilityCategories, abilities, immunities } =
      await loadChampionCatalogData();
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

  const [profiles, rosterEntries, catalogData, attackPreferences] = await Promise.all([
    getUserProfiles(),
    prisma.roster.findMany({
      where: { playerId: player.id },
      include: {
        champion: {
          include: {
            tags: { select: { id: true, name: true } },
            abilities: {
              include: {
                ability: {
                  select: {
                    name: true,
                    iconUrl: true,
                    gameGlossaryTermId: true,
                    description: true,
                    gameGlossaryTerm: { select: { raw: true } },
                    categories: { select: { name: true } },
                  },
                },
                synergyChampions: {
                  include: {
                    champion: { select: { name: true, images: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ stars: "desc" }, { rank: "desc" }],
    }),
    loadChampionCatalogData(),
    prisma.playerAttackPreference.findMany({ where: { playerId: player.id }, select: { championId: true } }),
  ]);
  const { allChampions, tags, abilityCategories, abilities, immunities } =
    catalogData;

  // Safely map and type-cast the roster entries to ensure JsonValue fields match our local interfaces
  const resistanceIndex = await getResistanceIndex();
  const typedRosterEntries: ProfileRosterEntry[] = rosterEntries.map(
    (entry) => ({
      ...entry,
      ...normalizeRosterAscensionState(entry),
      champion: {
        ...withChampionAscensionEligibility(withChampionAscensionLimits(entry.champion)),
        images: entry.champion.images as unknown as ChampionImages,
        abilities: attachResistances(
          entry.champion.abilities,
          resistanceIndex,
        ).map((link) => ({
          ...link,
          synergyChampions: link.synergyChampions.map((synergy) => ({
            ...synergy,
            champion: {
              ...synergy.champion,
              images: synergy.champion.images as unknown as ChampionImages,
            },
          })),
        })),
      },
    }),
  );

  const {
    options: insightOptions,
    insights: {
      prestigeMap,
      recommendations,
      sigRecommendations,
      potentialRecommendations,
      top30Average,
      top30Cutoff,
    },
  } = await loadRosterPrestigeInsightSnapshot(typedRosterEntries, searchParams);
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
          initialRoster={typedRosterEntries}
          initialAttackPreferences={attackPreferences.map(preference => preference.championId)}
          allChampions={allChampions}
          player={player}
          profiles={profiles}
          shareUrl={shareUrl}
          top30Average={top30Average || player.championPrestige || 0}
          top30Cutoff={top30Cutoff}
          prestigeMap={prestigeMap}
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

async function loadChampionCatalogData() {
  const [championRows, tags, abilityCategories] = await Promise.all([
    getCachedAllChampions(),
    prisma.tag.findMany({ orderBy: { name: "asc" } }),
    prisma.abilityCategory.findMany({ orderBy: { name: "asc" } }),
  ]);
  const allChampions = championRows.map(withChampionAscensionLimits);
  const { abilities, immunities } = rosterKitOptions(
    allChampions.flatMap((champion) => champion.abilities ?? []),
  );

  return { allChampions, tags, abilityCategories, abilities, immunities };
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
