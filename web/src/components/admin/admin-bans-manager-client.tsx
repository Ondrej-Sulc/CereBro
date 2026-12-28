"use client"

import { useState } from "react"
import type { SeasonBanWithChampion } from "@cerebro/core/data/war-planning/types"
import type { ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox"
import { addSeasonBan, deleteSeasonBan } from "@/app/admin/bans/actions"
import dynamic from "next/dynamic"
import Image from "next/image"
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper"
import { SeasonRules } from "./season-rules"

const ChampionCombobox = dynamic(
  () => import("@/components/comboboxes/ChampionCombobox").then(mod => mod.ChampionCombobox),
  { ssr: false }
)

export default function AdminBansManagerClient({ initialBans, champions }: {
  initialBans: SeasonBanWithChampion[]
  champions: ChampionComboboxOption[]
}) {
  const [championId, setChampionId] = useState("")
  return (
    <SeasonRules noun="ban" rules={initialBans} ready={!!championId} remove={deleteSeasonBan}
      describe={ban => ban.champion.name}
      render={({ champion }) => (
        <div className="flex items-center gap-2">
          <Image src={getChampionImageUrlOrPlaceholder(champion.images, "64")} alt="" width={36} height={36} className="rounded-md" />
          {champion.name}
        </div>
      )}
      add={async (season, min, max) => {
        await addSeasonBan(season, min, max, Number(championId))
        setChampionId("")
      }}>
      <div className="space-y-1">
        <p>Champion</p>
        <ChampionCombobox champions={champions} value={championId} onSelect={setChampionId} />
      </div>
    </SeasonRules>
  )
}
