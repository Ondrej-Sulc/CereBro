"use client";

import { useState, useEffect } from "react";
import { SeasonRules } from "./season-rules";
import { WarTactic, Tag } from "@prisma/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Check, ChevronsUpDown } from "lucide-react";
import { addTactic, deleteTactic } from "@/app/admin/tactics/actions";
import { searchWarTags } from "@/app/admin/tactics/tag-actions";
import { cn } from "@/lib/utils";

type WarTacticWithTags = WarTactic & {
    attackTag: Tag | null;
    defenseTag: Tag | null;
};

interface AdminTacticManagerClientProps {
    initialTactics: WarTacticWithTags[];
}

export default function AdminTacticManagerClient({ initialTactics }: AdminTacticManagerClientProps) {
    const [name, setName] = useState("");
    const [attackTag, setAttackTag] = useState("");
    const [defenseTag, setDefenseTag] = useState("");

    return (
        <SeasonRules noun="tactic" rules={initialTactics}
            ready={!!(name.trim() && attackTag.trim() && defenseTag.trim())}
            remove={deleteTactic}
            describe={rule => [rule.name, rule.attackTag?.name, rule.defenseTag?.name].filter(Boolean).join(" · ") || "Unnamed tactic"}
            render={rule => (
                <>
                    {rule.name || "Unnamed tactic"}
                    <div className="mt-1 flex flex-wrap gap-1">
                        {rule.attackTag && <Badge className="bg-orange-400/10 text-orange-300">Attack · {rule.attackTag.name}</Badge>}
                        {rule.defenseTag && <Badge className="bg-indigo-400/10 text-indigo-300">Defense · {rule.defenseTag.name}</Badge>}
                    </div>
                </>
            )}
            add={async (season, min, max) => {
                await addTactic(season, min, max, attackTag, defenseTag, name.trim());
                setAttackTag("");
                setDefenseTag("");
                setName("");
            }}>
            <label className="block space-y-1">Display name
                <Input value={name} onChange={event => setName(event.target.value)} />
            </label>
            <div className="space-y-1">
                <p>Attack tag</p>
                <TagSelector value={attackTag} onChange={setAttackTag} placeholder="Choose attack tag" />
            </div>
            <div className="space-y-1">
                <p>Defense tag</p>
                <TagSelector value={defenseTag} onChange={setDefenseTag} placeholder="Choose defense tag" />
            </div>
        </SeasonRules>
    );
}

function TagSelector({ value, onChange, placeholder }: { value: string, onChange: (val: string) => void, placeholder: string }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [lookup, setLookup] = useState<{ query: string; tags: Tag[] | null } | null>(null);
    const term = query.trim();
    const result = lookup?.query === term ? lookup : null;

    useEffect(() => {
        if (!open) return;
        let active = true;
        const timer = setTimeout(async () => {
            try {
                const tags = await searchWarTags(term);
                if (active) setLookup({ query: term, tags });
            } catch {
                if (active) setLookup({ query: term, tags: null });
            }
        }, 300);
        return () => { active = false; clearTimeout(timer); };
    }, [term, open]);

    return (
        <Popover open={open} onOpenChange={next => { setOpen(next); setLookup(null); }}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox" aria-label={placeholder}
                    aria-expanded={open}
                    className="w-full justify-between bg-slate-900 border-slate-800 text-left font-normal"
                >
                    {value ? <span className="truncate">{value}</span> : <span className="text-muted-foreground">{placeholder}</span>}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[300px] p-0 bg-slate-950 border-slate-800">
                <Command shouldFilter={false}>
                    <CommandInput placeholder="Search tags..." value={query} onValueChange={value => { if (value.trim() !== term) setLookup(null); setQuery(value); }} />
                    <CommandList>
                        <CommandEmpty>
                            {!result ? "Looking up tags…" : result.tags === null ? (
                                <span role="alert">Lookup failed. Reopen the list to retry.</span>
                            ) : !term ? "No tags found." : result.tags.length === 0 && (
                                <button type="button"
                                    className="p-2 text-sm text-sky-400 cursor-pointer hover:bg-slate-900 px-4 py-2"
                                    onClick={() => {
                                        onChange(term);
                                        setOpen(false);
                                    }}
                                >
                                    Use &quot;{term}&quot;
                                </button>
                            )}
                        </CommandEmpty>
                        <CommandGroup>
                            {result?.tags?.map((tag) => (
                                <CommandItem
                                    key={tag.id}
                                    value={tag.name}
                                    onSelect={() => {
                                        onChange(tag.name);
                                        setOpen(false);
                                    }}
                                >
                                    <Check
                                        className={cn(
                                            "mr-2 h-4 w-4",
                                            value === tag.name ? "opacity-100" : "opacity-0"
                                        )}
                                    />
                                    {tag.name}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
