import { curatedNodeModifierSelect } from "@cerebro/core/domain/node-modifiers/native-icons";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getQuestPlanById } from "@/app/actions/quest-catalog";
import AdminQuestBuilderClient from "@/components/admin/quests/admin-quest-builder-client";
import type { QuestWithRelations } from "@/components/admin/quests/admin-quest-builder/types";
import { Champion } from "@/types/champion";
import { ensureAdmin } from "../../actions";
import { cache } from "react";

const getQuestPlan = cache(async (id: string) => getQuestPlanById(id));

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

    // Map creators to User data to get their names
    const creatorsWithUsers = await Promise.all((quest.creators || []).map(async (creator) => {
        const user = await prisma.user.findFirst({
            where: {
                accounts: {
                    some: {
                        provider: "discord",
                        providerAccountId: creator.discordId
                    }
                }
            }
        });
        return {
            ...creator,
            name: user?.name || "Unknown Creator"
        };
    }));

    const enrichedQuest = {
        ...quest,
        creators: creatorsWithUsers
    };

    const [categories, tags, champions, nodeModifiers] = await Promise.all([
        prisma.questCategory.findMany({ orderBy: { order: "asc" } }),
        prisma.tag.findMany({ orderBy: { name: "asc" } }),
        prisma.champion.findMany({ orderBy: { name: "asc" }, include: { tags: true } }),
        prisma.nodeModifier.findMany({ orderBy: { name: "asc" }, select: curatedNodeModifierSelect }),
    ]);

    return (
        <div className="space-y-6">
            <AdminQuestBuilderClient
                initialQuest={enrichedQuest as QuestWithRelations}
                categories={categories}
                tags={tags}
                champions={champions as unknown as Champion[]}
                nodeModifiers={nodeModifiers}
            />
        </div>
    );
}
