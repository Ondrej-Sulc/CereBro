"use client"

import Image from "next/image"
import { ChampionClass, ChampionAbilityLink, Ability, Attack, Hit } from "@prisma/client"
import { ChampionImages } from "@/types/champion"
import { cn } from "@/lib/utils"
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper'
import { getChampionClassColors } from "@/lib/championClassHelper"

import { Prisma } from "@prisma/client"

export type AdminChampionData = {
    id: number
    name: string
    shortName: string
    class: ChampionClass
    images: ChampionImages
    releaseDate: Date | null
    isPlayable: boolean
    obtainable: string[]
    fullAbilities: Prisma.JsonValue
    _count: { abilities: number }
    attacks: (Attack & { hits: Hit[] })[]
    abilities: (ChampionAbilityLink & { 
        ability: Ability,
        synergyChampions: {
            champion: {
                id: number
                name: string
                images: ChampionImages
            }
        }[]
    })[]
}

interface AdminChampionCardProps {
    champion: AdminChampionData
    onClick: () => void
}

export function AdminChampionCard({ champion, onClick }: AdminChampionCardProps) {
    const classColors = getChampionClassColors(champion.class)

    return (
        <button type="button" onClick={onClick} title={champion.name}
            className="flex items-center gap-2 rounded-lg border bg-card p-2 text-left transition-colors hover:border-cyan-400/50 hover:bg-muted">
            <Image src={getChampionImageUrlOrPlaceholder(champion.images, "128")} alt="" width={48} height={48}
                className={cn("size-12 shrink-0 rounded-md border object-cover", classColors.border, classColors.bg)} />
            <span className="min-w-0">
                <span className="block text-[13px] font-semibold leading-4 text-slate-100">{champion.name}</span>
                <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                    {champion._count.abilities} links · {champion.attacks.length} attacks
                </span>
            </span>
        </button>
    )
}
