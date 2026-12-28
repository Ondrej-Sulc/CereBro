"use client";

import { useState } from "react";
import { Check, Columns3, RotateCcw, Search } from "lucide-react";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import { AllianceDialogContent } from "./alliance-dialog";
import styles from "./alliance-masteries.module.css";

export const treeNames = ["Offense", "Defense", "Proficiencies"] as const;
const defaults = ["mystic-dispersion", "willpower"];
const preference = "cerebro.alliance.masteryColumns";
const limit = 6;

export function readColumns(): string[] {
    try {
        const ids: unknown = JSON.parse(localStorage.getItem(preference) ?? "null");
        if (Array.isArray(ids)) {
            const valid = [...new Set(ids.filter(id => MASTERIES.some(node => node.id === id)))];
            if (valid.length) return valid.slice(0, limit);
        }
    } catch { /* Storage is optional. */ }
    return defaults;
}

export function MasteryIcon({ node }: { node: Mastery }) {
    return <span aria-hidden="true" data-tree={node.tree} className={styles.icon}
        style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />;
}

export function MasteryColumns({ columns, onChange }: { columns: string[]; onChange: (ids: string[]) => void }) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(columns);
    const [query, setQuery] = useState("");
    const matches = MASTERIES.filter(node => node.name.toLowerCase().includes(query.trim().toLowerCase()));
    function apply() {
        onChange(draft);
        try { localStorage.setItem(preference, JSON.stringify(draft)); } catch { /* Use in-memory selection. */ }
        setOpen(false);
    }
    return <Dialog open={open} onOpenChange={next => {
        if (next) { setDraft(columns); setQuery(""); }
        setOpen(next);
    }}>
        <DialogTrigger className={styles.columns}><Columns3 size={15} aria-hidden="true" /> Columns</DialogTrigger>
        <AllianceDialogContent title="Compare masteries" icon={Columns3}
            description="Choose up to six ranks to show beside each member’s tree totals.">
            <label className="mx-4 my-3 flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/60 px-3 focus-within:border-indigo-400 sm:mx-6">
                <Search className="size-4 text-slate-400" aria-hidden="true" />
                <input type="search" aria-label="Find a mastery" placeholder="Find a mastery" value={query}
                    onChange={event => setQuery(event.target.value)} className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm" />
            </label>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6">
                {treeNames.map(tree => {
                    const nodes = matches.filter(node => node.tree === tree);
                    if (!nodes.length) return null;
                    return <fieldset key={tree} className="mb-3">
                        <legend data-tree={tree} className={styles.legend}>{tree}</legend>
                        <div className="grid gap-1 sm:grid-cols-2">
                            {nodes.map(node => {
                                const selected = draft.includes(node.id);
                                return <button key={node.id} className={styles.option} aria-pressed={selected}
                                    disabled={!selected && draft.length >= limit}
                                    onClick={() => setDraft(selected ? draft.filter(id => id !== node.id) : [...draft, node.id])}>
                                    <MasteryIcon node={node} /> {node.name}
                                    {selected && <Check size={16} aria-hidden="true" className="ml-auto" />}
                                </button>;
                            })}
                        </div>
                    </fieldset>;
                })}
                {!matches.length && <p className="py-4 text-sm text-slate-400">No matching masteries.</p>}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-800 px-4 py-3 sm:px-6">
                <button className="inline-flex min-h-10 items-center gap-1.5 text-sm text-slate-300 hover:text-white"
                    onClick={() => { setDraft(defaults); setQuery(""); }}><RotateCcw size={14} /> Defaults</button>
                <span className="text-xs tabular-nums text-slate-400" aria-live="polite">{draft.length} / {limit}</span>
                <button className="min-h-10 rounded-lg bg-indigo-200 px-4 text-sm font-semibold text-slate-950 hover:bg-indigo-100 disabled:opacity-40"
                    disabled={!draft.length} onClick={apply}>Apply</button>
            </div>
        </AllianceDialogContent>
    </Dialog>;
}
