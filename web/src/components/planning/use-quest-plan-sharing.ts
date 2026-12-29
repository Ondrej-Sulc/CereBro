"use client";

import { useState } from "react";
import { BASE_QUEST_SCOPE_KEY } from "@/lib/quest-objectives";
import { getShareablePlanId } from "@/app/actions/quest-plan-sharing";
import type { QuestTimelineProps } from "./types";

type Toast = (input: {
    title: string;
    description?: string;
    variant?: "default" | "destructive";
}) => void;

export function useQuestPlanSharing({
    quest,
    shareScope,
    toast,
}: {
    quest: Pick<QuestTimelineProps["quest"], "id" | "status">;
    shareScope: QuestTimelineProps["shareScope"];
    toast: Toast;
}) {
    const [isSharing, setIsSharing] = useState(false);
    const [shareSuccess, setShareSuccess] = useState(false);

    // The legacy share link represents only the base plan, never an objective.
    if (quest.status !== "VISIBLE" || shareScope?.scopeKey !== BASE_QUEST_SCOPE_KEY) {
        return { isSharing, shareSuccess, sharePlan: undefined };
    }

    const sharePlan = async () => {
        setIsSharing(true);
        try {
            const planId = await getShareablePlanId(quest.id, shareScope);
            const url = `${window.location.origin}/planning/quests/shared/${encodeURIComponent(planId)}`;
            await navigator.clipboard.writeText(url);
            setShareSuccess(true);
            toast({ title: "Link Copied!", description: "Share link copied to clipboard." });
            setTimeout(() => setShareSuccess(false), 2000);
        } catch {
            toast({ title: "Error", description: "Failed to generate share link.", variant: "destructive" });
        } finally {
            setIsSharing(false);
        }
    };

    return {
        isSharing,
        shareSuccess,
        sharePlan,
    };
}
