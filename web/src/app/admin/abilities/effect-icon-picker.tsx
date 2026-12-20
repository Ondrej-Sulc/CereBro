"use client"

import { useMemo, useState } from "react"
import { Check, RotateCcw } from "lucide-react"
import { EffectGlyph } from "@/components/effect-glyph"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { effectIconSymbols, type EffectIconOverride } from "@/lib/effect-icons"
import { isOfficialEffectIcon } from "@/lib/game-icon-url"
import { saveEffectIconOverride } from "./actions"

type AbilityIcon = { id: number; name: string; iconUrl: string | null }
type Modifier = EffectIconOverride["modifier"]

const symbols = effectIconSymbols.map(symbol => ({
    name: symbol[0].toUpperCase() + symbol.slice(1),
    icon: { symbol },
})).sort((a, b) => a.name.localeCompare(b.name))

export function EffectIconPicker({ ability, abilities, current, trigger, onClose }: {
    ability: AbilityIcon & { color?: string; categories: { name: string }[] }
    abilities: AbilityIcon[]
    current: (EffectIconOverride & { abilityId?: number }) | null
    trigger: HTMLButtonElement
    onClose: () => void
}) {
    const { toast } = useToast()
    const gameIcons = useMemo(() => abilities.flatMap(({ id, name, iconUrl }) =>
        isOfficialEffectIcon(iconUrl) ? [{ abilityId: id, name, icon: { url: iconUrl } }] : []
    ), [abilities])
    // Keep an unavailable saved icon distinct from an explicit reset.
    const initial = !current ? null : "symbol" in current
        ? symbols.find(item => item.icon.symbol === current.symbol)
        : gameIcons.find(item => current.abilityId ? item.abilityId === current.abilityId : item.icon.url === current.url)
    const [selected, setSelected] = useState(initial)
    const [modifier, setModifier] = useState<Modifier>(current?.modifier)
    const [source, setSource] = useState(!gameIcons.length || (current && "symbol" in current) ? "Symbols" : "Game icons")
    const [search, setSearch] = useState("")
    const [limit, setLimit] = useState(24)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState(false)

    const input = { name: ability.name, iconUrl: ability.iconUrl, categories: ability.categories.map(c => c.name) }
    const preview = selected === undefined ? current : selected && { ...selected.icon, modifier }
    const changed = selected !== initial || (selected != null && modifier !== current?.modifier)
    const query = search.trim().toLowerCase()
    const matches = (source === "Game icons" ? gameIcons : symbols)
        .filter(item => item.name.toLowerCase().includes(query))

    async function save() {
        if (saving || !changed || selected === undefined) return
        setSaving(true)
        setError(false)
        try {
            const choice = selected && ("abilityId" in selected ? { abilityId: selected.abilityId } : selected.icon)
            await saveEffectIconOverride(ability.id, choice && modifier ? { ...choice, modifier } : choice)
            toast({ title: selected ? "Effect icon saved" : "Automatic icon restored" })
            onClose()
        } catch {
            setSaving(false)
            setError(true)
        }
    }

    return (
        <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
            <DialogContent className="max-h-[94dvh] w-[calc(100%-1rem)] grid-cols-1 gap-3 overflow-y-auto rounded-xl p-4 sm:p-5"
                onCloseAutoFocus={event => { event.preventDefault(); trigger.focus() }}>
                <DialogHeader>
                    <DialogTitle className="break-words leading-tight">Icon for {ability.name}</DialogTitle>
                    <DialogDescription>Changes the website icon only. Discord emoji stay the same.</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-3 divide-x rounded-lg border bg-muted/30">
                    {([["Automatic", null], ["Current", current], ["Preview", preview]] as const).map(([label, icon]) => (
                        <div key={label} className="flex flex-col items-center gap-2 py-3 text-xs text-muted-foreground last:text-primary">
                            <EffectGlyph variant="badge" color={ability.color} {...input} size={40} override={icon} />
                            {label}
                        </div>
                    ))}
                </div>
                <fieldset disabled={saving} className="min-w-0 space-y-3">
                    <legend className="sr-only">Choose an effect icon</legend>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                        {["Game icons", "Symbols"].map(group => (
                            <Button key={group} variant={source === group ? "outline" : "ghost"} aria-pressed={source === group}
                                onClick={() => { setSource(group); setSearch(""); setLimit(24) }}>
                                {group}
                            </Button>
                        ))}
                    </div>
                    <Input type="search" aria-label="Search icons" placeholder={`Search ${source.toLowerCase()}`}
                        value={search} onChange={event => { setSearch(event.target.value); setLimit(24) }} />
                    <div key={source + query} className="grid h-[clamp(9rem,28dvh,18rem)] grid-cols-3 content-start gap-1.5 overflow-y-auto overscroll-contain p-1 sm:grid-cols-4">
                        {matches.slice(0, limit).map(item => (
                            <label key={item.name} title={item.name} className="relative cursor-pointer">
                                <input type="radio" className="peer sr-only" name="effect-icon" checked={selected === item}
                                    onChange={() => setSelected(item)} />
                                <span className="flex h-full flex-col items-center gap-1 rounded-md border p-2 text-center text-xs hover:bg-muted peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                                    <EffectGlyph name={ability.name} override={item.icon} size={24} />
                                    <span className="line-clamp-2 break-words">{item.name}</span>
                                </span>
                                {selected === item && <Check className="absolute right-1 top-1 size-3 text-primary" />}
                            </label>
                        ))}
                        {matches.length > limit && <Button variant="ghost" className="col-span-full" onClick={() => setLimit(limit + 24)}>Show more</Button>}
                        {!matches.length && <p role="status" className="col-span-full py-4 text-center text-sm text-muted-foreground">No matching icons</p>}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-sm">
                        <span aria-live="polite" className="min-w-0 break-words font-medium">
                            {selected?.name ?? (selected === null ? "Automatic" : "Saved icon")}
                        </span>
                        <label className="flex items-center gap-2">
                            Modifier
                            <select className="h-10 rounded-md border bg-card px-2 disabled:opacity-50" disabled={!selected}
                                value={modifier ?? ""} onChange={event => setModifier((event.target.value || undefined) as Modifier)}>
                                <option value="">None</option>
                                <option value="up">Up</option>
                                <option value="down">Down</option>
                                <option value="slash">Slash</option>
                                <option value="remove">Remove</option>
                                <option value="duration">Duration</option>
                            </select>
                        </label>
                    </div>
                </fieldset>
                {error && <p role="alert" className="text-sm text-rose-400">Could not save this icon. Try again or choose another icon.</p>}
                <div className="grid grid-cols-2 gap-2 border-t pt-3 sm:flex">
                    <Button className="col-span-2 px-1 sm:mr-auto" variant="ghost" disabled={saving || selected === null}
                        onClick={() => { setSelected(null); setModifier(undefined) }}>
                        <RotateCcw />Reset to automatic
                    </Button>
                    <Button variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
                    <Button disabled={saving || !changed} onClick={save}>{saving ? "Saving…" : "Save icon"}</Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
