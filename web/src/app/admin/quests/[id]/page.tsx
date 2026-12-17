import { curatedNodeModifierSelect } from "@cerebro/core/domain/node-modifiers/native-icons";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { withQuestAvatar } from "@/lib/quest-avatars";
import { getQuestPlanById } from "@/app/actions/quest-catalog";
import AdminQuestBuilderClient from "@/components/admin/quests/admin-quest-builder-client";
import { Champion } from "@/types/champion";
import { ensureAdmin } from "../../actions";
import { cache } from "react";

const getQuestPlan = cache(async (id: string) => getQuestPlanById(id, true));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  await ensureAdmin("MANAGE_QUESTS");
  
  const { id } = await params;
  const quest = await getQuestPlan(id);

  if (!quest) {
    return {
      title: "Quest Builder - CereBro",
      description:
        "Edit a quest plan's settings, encounters, tags, creators, and recommended champions.",
    };
  }

  return {
    title: `${quest.title} - Quest Builder - CereBro`,
    description: `Edit settings, encounters, tags, creators, and recommended champions for ${quest.title}.`,
  };
}

export default async function AdminQuestBuilderPage({ params }: { params: Promise<{ id: string }> }) {
    await ensureAdmin("MANAGE_QUESTS");

    const { id } = await params;

    const quest = await getQuestPlan(id);
    if (!quest) {
        notFound();
    }

    const [categories, tags, champions, nodeModifiers, featuredPlayers] = await Promise.all([
        prisma.questCategory.findMany({ orderBy: { order: "asc" } }),
        prisma.tag.findMany({ orderBy: { name: "asc" } }),
        prisma.champion.findMany({ orderBy: { name: "asc" }, include: { tags: true } }),
        prisma.nodeModifier.findMany({ orderBy: { name: "asc" }, select: curatedNodeModifierSelect }),
        // Settings edit base features, including any creators omitted from the public avatar list.
        prisma.player.findMany({
            where: { playerQuestPlans: { some: { questPlanId: id, scopeKey: "base", isFeatured: true, questObjectiveId: null } } },
            select: { id: true, ingameName: true, avatar: true },
            orderBy: { ingameName: "asc" },
        }),
    ]);

    return (
        <div className="space-y-6">
            <AdminQuestBuilderClient
                initialQuest={{ ...quest, featuredPlayers: featuredPlayers.map(withQuestAvatar) }}
                categories={categories}
                tags={tags}
                champions={champions as unknown as Champion[]}
                nodeModifiers={nodeModifiers}
            />
        </div>
    );
}
