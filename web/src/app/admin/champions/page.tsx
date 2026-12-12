import { AdminHeader } from "@/app/admin/components/admin-header"
import type { Metadata } from "next"
import { getChampions, getAbilities } from "./actions"
import { ChampionList } from "./champion-list"
import { ensureAdmin } from "../actions"
import { BulkImportsPanel } from "./bulk-imports-panel"
import { AdminTabs } from "@/app/admin/components/admin-tabs"
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export const metadata: Metadata = {
  title: "Champion Management - CereBro",
  description:
    "Manage champion data and related ability mappings used throughout CereBro.",
}

export default async function AdminChampionsPage() {
  await ensureAdmin("MANAGE_CHAMPIONS")

  const [champions, abilities] = await Promise.all([
    getChampions(),
    getAbilities()
  ])

  return (
    <div className="space-y-6">
      <AdminHeader id="champions" />

      <AdminTabs tabs={["champions", "imports"]} className="space-y-4">
        <TabsList>
          <TabsTrigger value="champions">Champion Editor</TabsTrigger>
          <TabsTrigger value="imports">Bulk Imports</TabsTrigger>
        </TabsList>

        <TabsContent value="champions" className="mt-0">
          <ChampionList
            initialChampions={champions}
            allAbilities={abilities}
          />
        </TabsContent>

        <TabsContent value="imports" className="mt-0">
          <BulkImportsPanel />
        </TabsContent>
      </AdminTabs>
    </div>
  )
}
