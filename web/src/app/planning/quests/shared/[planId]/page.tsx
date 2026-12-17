import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getPlayerQuestPlanForViewing } from "@/app/actions/quest-plan-sharing";
import { ReadOnlyPlanShell } from "@/components/planning/read-only-plan-shell";
import { cache } from "react";

interface SharedPlanPageProps {
    params: Promise<{ planId: string }>;
}

const getSharedPlan = cache(async (planId: string) => getPlayerQuestPlanForViewing(planId));

export async function generateMetadata({ params }: SharedPlanPageProps): Promise<Metadata> {
    const { planId } = await params;
    const plan = await getSharedPlan(planId);

    if (!plan || plan.kind === "redirect") {
        return {
            title: "Shared Quest Plan - CereBro",
            description: "View a shared read-only quest plan with selected counters and encounter picks.",
        };
    }

    return {
        title: `${plan.questPlan.title} - Shared Quest Plan - CereBro`,
        description: `View ${plan.player.ingameName}'s shared quest plan with selected counters for each encounter.`,
    };
}

export default async function SharedPlanPage({ params }: SharedPlanPageProps) {
    const { planId } = await params;

    const plan = await getSharedPlan(planId);
    if (!plan) notFound();
    if (plan.kind === "redirect") redirect(plan.redirectTo);

    return (
        <ReadOnlyPlanShell
            plan={plan}
            quest={plan.questPlan}
            player={plan.player}
            backLinkHref="/planning/quests"
            backLinkText="Back to My Plans"
            subtitle="Shared Quest Plan"
        />
    );
}
