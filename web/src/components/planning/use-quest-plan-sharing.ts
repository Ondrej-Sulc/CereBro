"use client";

import { useState } from "react";
import { getShareablePlanId } from "@/app/actions/quest-plan-sharing";
import type { QuestTimelineProps } from "./types";

type Toast = (input: {
    title: string;
    description?: string;
    variant?: "default" | "destructive";
}) => void;

export function useQuestPlanSharing({
    quest,
    writeScope,
    toast,
}: {
    quest: QuestTimelineProps["quest"];
    writeScope: NonNullable<QuestTimelineProps["writeScope"]> | null;
    toast: Toast;
}) {
    const [isSharing, setIsSharing] = useState(false);
    const [shareSuccess, setShareSuccess] = useState(false);

    const sharePlan = async () => {
        if (quest.status !== "VISIBLE" || writeScope?.scopeKey !== "base") return;
        setIsSharing(true);
        try {
            const planId = await getShareablePlanId(quest.id, writeScope);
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
