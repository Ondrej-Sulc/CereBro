'use server'

import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import {
    applyPlayerQuestPlanningMutation,
    type LegacyWriteScope,
    type QuestPlanningMutationInput,
} from "@/lib/quest-planning-mutation";
import { withActionContext } from "@/lib/with-request-context";
import { revalidatePath, revalidateTag } from "next/cache";

async function applyCurrentPlayerQuestMutation(scope: LegacyWriteScope | null, mutation: QuestPlanningMutationInput) {
    const actor = await getUserPlayerWithAlliance();
    if (!actor) throw new Error("Unauthorized");
    const result = await applyPlayerQuestPlanningMutation({ actor, scope, mutation });
    revalidatePath("/planning/quests");
    revalidatePath(`/planning/quests/${result.questPlanId}`);
    revalidateTag('quest-plans', 'default');
    revalidateTag('quest-plan-detail', 'default');
    if (result.invalidateCounterStats) {
        revalidateTag(`quest-popular-counters-${result.questPlanId}`, 'default');
        revalidateTag('quest-popular-counters', 'default');
        if (actor.allianceId) {
            revalidateTag(`quest-alliance-picks-${result.questPlanId}-${actor.allianceId}`, 'default');
            revalidateTag('quest-alliance-picks', 'default');
        }
    }
    return { success: true };
}

export const savePlayerQuestRouteChoice = withActionContext('savePlayerQuestRouteChoice', async (
    questPlanId: string, sectionId: string, pathId: string, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "routeChoice", questPlanId, sectionId, pathId }));

export const savePlayerQuestCounter = withActionContext('savePlayerQuestCounter', async (
    questPlanId: string, questEncounterId: string, championId: number | null,
    championStars: number | null, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "counter", questPlanId, questEncounterId, championId, championStars }));

export const savePlayerQuestPrefightChampion = withActionContext('savePlayerQuestPrefightChampion', async (
    questPlanId: string, questEncounterId: string, championId: number | null,
    championStars: number | null, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "prefight", questPlanId, questEncounterId, championId, championStars }));

export const savePlayerQuestEncounterRevives = withActionContext('savePlayerQuestEncounterRevives', async (
    questPlanId: string, questEncounterId: string, revivesUsed: number, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "revives", questPlanId, questEncounterId, revivesUsed }));

export const clearAllQuestCounters = withActionContext('clearAllQuestCounters', async (
    questPlanId: string, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "clearCounters", questPlanId }));

export const savePlayerQuestSynergy = withActionContext('savePlayerQuestSynergy', async (
    questPlanId: string, championId: number, isRemoving: boolean, scope: LegacyWriteScope | null
) => applyCurrentPlayerQuestMutation(scope, { kind: "synergy", questPlanId, championId, isRemoving }));
