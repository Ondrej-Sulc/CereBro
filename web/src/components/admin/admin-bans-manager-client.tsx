"use client"

import { useMemo, useState } from "react"
import type { SeasonBanWithChampion } from "@cerebro/core/data/war-planning/types"
import type { Champion, ChampionImages } from "@/types/champion"
import { toChampionImages } from "@/components/planning/types"
import { addSeasonBan, deleteSeasonBan } from "@/app/admin/bans/actions"
import dynamic from "next/dynamic"
import Image from "next/image"
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper"
import { SeasonRules } from "./season-rules"

const ChampionCombobox = dynamic(
  () => import("@/components/comboboxes/ChampionCombobox").then(mod => mod.ChampionCombobox),
  { ssr: false }
)

type BanChampion = Pick<Champion, "id" | "name" | "class"> & {
  images: Pick<ChampionImages, "p_64" | "p_128">
}

export default function AdminBansManagerClient({ initialBans, champions }: {
  initialBans: SeasonBanWithChampion[]
  champions: BanChampion[]
}) {
  const [championId, setChampionId] = useState("")
  const options = useMemo(() => champions.map(champion => ({
    ...champion,
    images: toChampionImages(champion.images),
  })), [champions])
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
        <ChampionCombobox champions={options} value={championId} onSelect={setChampionId} />
      </div>
    </SeasonRules>
  )
}
