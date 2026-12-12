import { AdminHeader } from "@/app/admin/components/admin-header"
import type { Metadata } from "next"
import { getAbilityCategories, getAbilities } from "./actions"
import { CategoryList } from "./category-list"
import { AbilityList } from "./ability-list"
import { ensureAdmin } from "../actions"
import { AdminTabs } from "@/app/admin/components/admin-tabs"
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export const metadata: Metadata = {
  title: "Abilities & Categories - CereBro",
  description:
    "Manage ability categories and individual abilities used in champion data.",
}

export default async function AdminAbilitiesPage() {
  await ensureAdmin("MANAGE_CHAMPIONS")

  const [categories, abilities] = await Promise.all([getAbilityCategories(), getAbilities()])

  return (
    <div className="space-y-6">
      <AdminHeader id="abilities" />

      <AdminTabs tabs={["abilities", "categories"]} className="w-full">
        <TabsList className="grid w-full grid-cols-2 max-w-[400px]">
          <TabsTrigger value="abilities">Abilities ({abilities.length})</TabsTrigger>
          <TabsTrigger value="categories">Categories ({categories.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="categories" className="mt-6">
          <CategoryList initialCategories={categories} />
        </TabsContent>
        <TabsContent value="abilities" className="mt-6">
          <AbilityList initialAbilities={abilities} allCategories={categories.map(c => ({ id: c.id, name: c.name }))} />
        </TabsContent>
      </AdminTabs>
    </div>
  )
}
