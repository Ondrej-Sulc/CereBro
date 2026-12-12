"use client"

import { useSearchParams } from "next/navigation"
import { useState, useTransition, type ReactNode } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { MCOC_TIER_PRESETS, tierLabel, validateRange } from "./war-range"
import { RemoveRule } from "./remove-rule"

type SeasonRule = { id: string; season: number; minTier: number | null; maxTier: number | null }

export function SeasonRules<T extends SeasonRule>({ noun, rules, describe, render, children, ready, add, remove }: {
  noun: string
  rules: T[]
  describe: (rule: T) => string
  render: (rule: T) => ReactNode
  children: ReactNode
  ready: boolean
  add: (season: number, min?: number, max?: number) => Promise<void>
  remove: (id: string) => Promise<unknown>
}) {
  const { toast } = useToast()
  const [pending, startTransition] = useTransition()
  const [season, setSeason] = useState("")
  const [min, setMin] = useState("")
  const [max, setMax] = useState("")
  const params = useSearchParams()
  const [requestedSeason, setFilter] = useState(params.get("season") ?? "")
  const [query, setQuery] = useState("")
  const minTier = min ? Number(min) : undefined
  const maxTier = max ? Number(max) : undefined
  const parsedSeason = Number(season)
  const error = validateRange(parsedSeason, minTier, maxTier)
  const preset = MCOC_TIER_PRESETS.find(item => String(item.min) === min && String(item.max) === max)
  const seasons = [...new Set(rules.map(rule => rule.season))].sort((a, b) => b - a)
  const filter = seasons.includes(Number(requestedSeason)) ? String(Number(requestedSeason)) : ""
  const shown = rules.filter(rule => (!filter || filter === String(rule.season)) &&
    describe(rule).toLowerCase().includes(query.trim().toLowerCase()))

  function save() {
    if (pending || error || !ready) return
    startTransition(async () => {
      try {
        await add(parsedSeason, minTier, maxTier)
        setFilter(String(parsedSeason))
        setQuery("")
        toast({ title: `Season ${parsedSeason} ${noun} added` })
      } catch {
        toast({ title: `Couldn’t add ${noun}`, description: "Check for an existing rule with the same season and tiers.", variant: "destructive" })
      }
    })
  }

  function deleteRule(rule: T) {
    startTransition(async () => {
      try {
        await remove(rule.id)
        if (rules.filter(item => item.season === rule.season).length === 1) {
          setFilter(current => Number(current) === rule.season ? "" : current)
        }
        toast({ title: `Season ${rule.season} ${noun} removed` })
      } catch {
        toast({ title: `Couldn’t remove ${noun}`, variant: "destructive" })
      }
    })
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,38%)]">
      <section className="min-w-0 rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-4">
          <Input className="grow basis-40" type="search" aria-label={`Search ${noun}s`} placeholder={`Search ${noun}s…`}
            value={query} onChange={event => setQuery(event.target.value)} />
          <select aria-label="Filter by season" className="h-10 rounded-md border bg-background px-2 text-sm" value={filter}
            onChange={event => setFilter(event.target.value)}>
            <option value="">All seasons</option>
            {seasons.map(value => <option value={value} key={value}>Season {value}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">{shown.length} of {rules.length}</span>
        </div>
        <ul className="max-h-[55dvh] divide-y overflow-y-auto xl:max-h-[65dvh]">
          {!shown.length && <li className="p-8 text-center text-sm text-muted-foreground">No matching {noun}s.</li>}
          {shown.map(rule => (
            <li key={rule.id} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40">
              <div className="w-24 text-xs text-muted-foreground">
                <div className="mb-1 font-semibold text-sky-300">Season {rule.season}</div>
                {tierLabel(rule.minTier, rule.maxTier)}
              </div>
              <div className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{render(rule)}</div>
              <RemoveRule label={`${describe(rule)} · Season ${rule.season} · ${tierLabel(rule.minTier, rule.maxTier)}`}
                disabled={pending} onRemove={() => deleteRule(rule)} />
            </li>
          ))}
        </ul>
      </section>
      <fieldset disabled={pending} className="min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm">
        <h2 className="text-base font-semibold">Add {noun}</h2>
        <label className="block space-y-1">Season
          <Input type="number" min={1} placeholder="Season number" value={season} onChange={event => setSeason(event.target.value)} />
        </label>
        <label className="block space-y-1">Tier preset
          <select className="block h-10 w-full rounded-md border bg-background px-2" value={preset?.name ?? ""}
            onChange={event => {
              const next = MCOC_TIER_PRESETS.find(item => item.name === event.target.value)
              setMin(next ? String(next.min) : "")
              setMax(next ? String(next.max) : "")
            }}>
            <option value="">Custom range</option>
            {MCOC_TIER_PRESETS.map(item => <option key={item.name}>{item.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">Min tier<Input type="number" min={1} placeholder="Any" value={min} onChange={event => setMin(event.target.value)} /></label>
          <label className="space-y-1">Max tier<Input type="number" min={1} placeholder="Any" value={max} onChange={event => setMax(event.target.value)} /></label>
        </div>
        {children}
        {season && error && <p role="alert" className="text-rose-300">{error}</p>}
        <Button className="w-full" disabled={pending || !ready || !!error} onClick={save}><Plus className="size-4" />Add {noun}</Button>
      </fieldset>
    </div>
  )
}
