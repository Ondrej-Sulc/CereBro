"use client"

import { useSearchParams } from "next/navigation"
import Image from "next/image"
import { useMemo, useState } from "react"
import { Ability, ChampionClass } from "@prisma/client"
import { AdminChampionCard, AdminChampionData } from "./champion-card"
import { ChampionEditor } from "./champion-editor"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search } from "lucide-react"
import { CLASSES, CLASS_ICONS } from "@/app/profile/roster/constants"
import { cn } from "@/lib/utils"
import { getChampionClassColors } from "@/lib/championClassHelper"

interface ChampionListProps {
  initialChampions: AdminChampionData[]
  allAbilities: Ability[]
}

export function ChampionList({ initialChampions, allAbilities }: ChampionListProps) {
  const [searchTerm, setSearchTerm] = useState("")
  const [coverage, setCoverage] = useState("all")
  const [selectedClass, setSelectedClass] = useState<ChampionClass | null>(null)
  const params = useSearchParams()
  const [selectedChampionId, setSelectedChampionId] = useState<number | null>(() => Number(params.get("champion")) || null)

  const focus = params.get("focus")
  const initialTab = Number(params.get("champion")) === selectedChampionId && (focus === "attacks" || focus === "abilities") ? focus : "info"
  const query = searchTerm.trim().toLowerCase()
  const championCards = useMemo(() => {
    const filteredChampions = initialChampions.filter(c => {
      if (selectedClass && c.class !== selectedClass) return false
      if (coverage === "abilities" && c._count.abilities > 0) return false
      if (coverage === "attacks" && c.attacks.length > 0) return false
      return !query || [c.name, c.shortName, String(c.id), ...c.abilities.map(link => link.ability.name)]
        .some(value => value.toLowerCase().includes(query))
    })

    return filteredChampions.map(champion => (
      <AdminChampionCard
        key={champion.id}
        champion={champion}
        onClick={() => setSelectedChampionId(champion.id)}
      />
    ))
  }, [initialChampions, selectedClass, coverage, query])

  const selectedChampion = initialChampions.find(c => c.id === selectedChampionId) || null
  
  // Champion list for the editor's synergy dropdown (includes images + class for avatar display)
  const simpleChampionList = initialChampions.map(c => ({ id: c.id, name: c.name, class: c.class, images: c.images }))

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
          <div className="relative min-w-0 grow basis-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              type="search" aria-label="Search champions" placeholder="Name, short name, ID or ability"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>

          <select aria-label="Data coverage" className="h-10 rounded-md border bg-background px-3 text-sm"
            value={coverage} onChange={event => setCoverage(event.target.value)}>
            <option value="all">All champions</option>
            <option value="abilities">No ability links</option>
            <option value="attacks">No attacks</option>
          </select>
          <span role="status" className="text-sm text-muted-foreground">{championCards.length} of {initialChampions.length}</span>
          <Button size="sm" variant="ghost" onClick={() => { setSelectedClass(null); setCoverage("all"); setSearchTerm("") }}>Reset</Button>
          <div className="flex w-full flex-wrap gap-1.5">
            <Button 
                variant={selectedClass === null ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setSelectedClass(null)}
                className="text-xs"
            >
                All
            </Button>
            {CLASSES.map(c => {
                const colors = getChampionClassColors(c)
                const isSelected = selectedClass === c
                return (
                    <Button
                        key={c}
                        aria-pressed={isSelected}
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedClass(isSelected ? null : c)}
                        className={cn(
                            "text-xs border transition-all gap-1.5 pl-1.5 pr-2.5",
                            isSelected 
                                ? cn(colors.bg, colors.border, colors.text, "brightness-125 font-bold") 
                                : "opacity-70 hover:opacity-100"
                        )}
                    >
                        <div className="relative w-4 h-4">
                            <Image 
                                src={CLASS_ICONS[c as keyof typeof CLASS_ICONS]} 
                                alt={c} 
                                fill 
                                className="object-contain" 
                            />
                        </div>
                        {c}
                    </Button>
                )
            })}
          </div>
      </div>

      {/* Grid */}
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(168px,1fr))]">
        {championCards}
      </div>

      {championCards.length === 0 && (
        <div className="text-center py-20 text-muted-foreground">
            No champions found matching your criteria.
        </div>
      )}

      <ChampionEditor
        initialTab={initialTab}
        champion={selectedChampion}
        allChampions={simpleChampionList}
        allAbilities={allAbilities}
        open={!!selectedChampion}
        onOpenChange={open => {
          if (open) return
          setSelectedChampionId(null)
          if (params.has("champion")) {
            const url = new URL(window.location.href)
            url.searchParams.delete("champion")
            url.searchParams.delete("focus")
            window.history.replaceState(null, "", url)
          }
        }}
      />
    </div>
  )
}
