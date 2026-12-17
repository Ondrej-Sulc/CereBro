import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getProfileQuestPlanForViewing } from "@/app/actions/quest-plan-sharing";
import { ReadOnlyPlanShell } from "@/components/planning/read-only-plan-shell";
import { cache } from "react";

interface PlayerQuestViewPageProps {
    params: Promise<{ id: string; questId: string }>;
    searchParams?: Promise<{ plan?: string | string[]; objective?: string | string[] }>;
}

const getProfilePlan = cache(getProfileQuestPlanForViewing);

async function resolveProfilePlan({ params, searchParams }: PlayerQuestViewPageProps) {
    const [{ id, questId }, query] = await Promise.all([params, searchParams]);
    return getProfilePlan(id, questId, query?.plan, query?.objective);
}

export async function generateMetadata(props: PlayerQuestViewPageProps): Promise<Metadata> {
    const plan = await resolveProfilePlan(props);
    if (!plan || plan.kind === "redirect") return { title: "Player quest plan - CereBro" };
    return {
        title: `${plan.player.ingameName}'s ${plan.questPlan.title} Plan - CereBro`,
        description: `View ${plan.player.ingameName}'s route and team for ${plan.questPlan.title}.`,
    };
}

export default async function PlayerQuestViewPage(props: PlayerQuestViewPageProps) {
    const plan = await resolveProfilePlan(props);
    if (!plan) notFound();
    if (plan.kind === "redirect") redirect(plan.redirectTo);
    const profileHref = `/player/${encodeURIComponent((await props.params).id)}`;
    return (
        <ReadOnlyPlanShell
            plan={plan}
            quest={plan.questPlan}
            player={plan.player}
            backLinkHref={profileHref}
            backLinkText={`Back to ${plan.player.ingameName}'s Profile`}
            subtitle="View-only"
            attributionHref={profileHref}
        />
    );
}
