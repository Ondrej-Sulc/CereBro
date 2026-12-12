import { AdminHeader } from "../components/admin-header"
import type { Metadata } from "next";
import AdminQuestManagerClient from "@/components/admin/quests/admin-quest-manager-client";
import { ensureAdmin } from "../actions";
import { getQuestCategories, getQuestPlans } from "@/app/actions/quest-catalog";

export const metadata: Metadata = {
  title: "Quest Planner Management - CereBro",
  description:
    "Create and manage standardized quest counters, categories, and guides for the alliance.",
};

export default async function AdminQuestsPage() {
    await ensureAdmin("MANAGE_QUESTS");

    const [quests, categories] = await Promise.all([getQuestPlans(), getQuestCategories()]);

    return (
        <div className="space-y-6">
            <AdminHeader id="quests" />
            <AdminQuestManagerClient initialQuests={quests} categories={categories} />
        </div>
    );
}
