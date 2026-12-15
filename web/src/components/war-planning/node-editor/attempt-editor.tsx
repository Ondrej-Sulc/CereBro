"use client";

import { useState } from "react";
import { Plus, Skull, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import type { Champion } from "@/types/champion";
import type { FightWithNode, PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import { attemptLabel, creditLabel, setContribution, type AttemptInput } from "@cerebro/core/domain/war-attempts";
import { saveWarAttempts } from "@/app/planning/attempt-actions";
import { useToast } from "@/hooks/use-toast";

const colors = ["#56ccff", "#a78bfa", "#34d399", "#fbbf24"];

type Props = {
  fight: FightWithNode;
  players: PlayerWithRoster[];
  champions: Champion[];
  readOnly: boolean;
  pendingDeath: boolean;
  onSaved?: () => void;
};

function append(rows: AttemptInput[]) {
  const prior = rows.at(-1)!;
  const next = { playerId: "", attackerId: 0, death: 0, contribution: null };
  if (prior.contribution == null) return [...rows, next];
  return setContribution([...rows, next], rows.length, Math.floor(prior.contribution / 2));
}

export function AttemptEditor({ fight, champions, players, readOnly, pendingDeath, onSaved }: Props) {
  const { toast } = useToast();
  // Keep the original revision while the planner polls in the background.
  const [draft, setDraft] = useState<Parameters<typeof saveWarAttempts>[0] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = [fight, ...(fight.attempts ?? [])];
  const shared = saved.length > 1;
  const rows = draft?.attempts ?? [];
  const estimated = rows[0]?.contribution == null;
  const ready = rows.every(row => row.playerId && row.attackerId && Number.isInteger(row.death) && row.death >= 0 && row.death <= 999);
  if (!shared && (readOnly || !fight.attackerId || !fight.playerId || !fight.defenderId)) return null;

  function open() {
    const attempts = saved.map(row => ({
      id: row.id, playerId: row.playerId ?? "", attackerId: row.attackerId ?? 0,
      death: row.death, contribution: row.contribution ?? null,
    }));
    setError("");
    setDraft({ fightId: fight.id, revision: fight.attemptRevision, defenderId: fight.defenderId!,
      previousDeaths: fight.death, attempts: shared ? attempts : append(attempts) });
  }
  function change(attempts: AttemptInput[]) {
    setDraft(previous => previous && { ...previous, attempts });
    setError("");
  }
  function update(i: number, patch: Partial<AttemptInput>) {
    change(rows.map((row, j) => i === j ? { ...row, ...patch } : row));
  }
  function removeLast() {
    const remaining = rows.slice(0, -1);
    if (remaining.length === 1) remaining[0] = { ...remaining[0], contribution: null };
    else if (!estimated) {
      const last = remaining.length - 1;
      remaining[last] = { ...remaining[last], contribution: remaining[last].contribution! + rows.at(-1)!.contribution! };
    }
    change(remaining);
  }
  async function save() {
    if (!draft || busy || !ready) return;
    setBusy(true);
    try {
      const result = await saveWarAttempts(draft);
      if (result.error) { setError(result.error); return; }
      setDraft(null);
      onSaved?.();
      toast({ title: "Fight results saved", description: "Node " + fight.node.nodeNumber + " · " + rows.length + (rows.length === 1 ? " attempt" : " attempts") });
    } catch {
      setError("Could not save attempts. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  return <>
    {shared && <section className="space-y-2 rounded-xl border border-sky-900 bg-sky-950/25 p-3 text-sm">
      <div className="flex items-center justify-between font-semibold text-sky-200">
        <span className="flex items-center gap-2"><Users size={16}/>Shared fight</span>
        <span className="flex items-center gap-1 text-red-300"><Skull size={15}/>{saved.reduce((sum, f) => sum + f.death, 0)}</span>
      </div>
      {saved.map(f => <div key={f.id} className="flex items-center justify-between gap-2 border-t border-sky-900/70 pt-2">
        <div className="min-w-0"><p className="truncate font-medium">{f.player?.ingameName ?? "Former player"} · {f.attacker?.name}</p>
          <p className="text-xs text-slate-300">{attemptLabel(f)} · {f.death} {f.death === 1 ? "death" : "deaths"}</p></div>
        <span className="font-semibold tabular-nums text-sky-200">{creditLabel(f)}</span>
      </div>)}
      {fight.contribution == null && <p className="text-xs text-slate-300">Estimated equal split</p>}
    </section>}
    {!readOnly && <Button type="button" variant="outline" className="min-h-10 border-sky-900 text-sky-200" onClick={open} disabled={pendingDeath}>
      {shared ? "Edit attempts" : <><Plus className="mr-1 h-4 w-4"/>Add attempt</>}
    </Button>}
    <Dialog open={!!draft} onOpenChange={val => { if (!val && !busy) setDraft(null); }}>
      <DialogContent data-attempt-editor="" className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-lg flex-col gap-0 overflow-hidden rounded-xl border-slate-700 bg-slate-950 p-0 text-slate-100"
        onOpenAutoFocus={event => { event.preventDefault(); (event.target as HTMLElement).focus(); }}
        onPointerDownOutside={event => event.preventDefault()}>
        <div className="border-b border-slate-800 px-4 py-4 pr-10">
          <DialogTitle>Node {fight.node.nodeNumber} · {fight.defender?.name}</DialogTitle>
          <DialogDescription className="mt-1 text-slate-300">Log results without changing the published plan.</DialogDescription>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          {rows.length > 1 && <div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
              <strong>Fight credit</strong>
              {estimated ? <span className="text-sky-200">Estimated equal split</span> :
                <button type="button" onClick={() => change(rows.map(row => ({ ...row, contribution: null })))} className="min-h-8 text-sky-300 underline">Reset to equal</button>}
            </div>
            <div className="my-2 flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-800" aria-hidden>
              {rows.map((row, i) => <span key={i} style={{ width: (row.contribution ?? 100 / rows.length) + "%", backgroundColor: colors[i % colors.length] }} />)}
            </div>
            <p className="text-xs leading-relaxed text-slate-300">Adjust any share to split 100%. Each death stays with the player who died.</p>
          </div>}
          {rows.map((row, i) => <section key={row.id ?? i} className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-3">
            <div className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ backgroundColor: colors[i % colors.length] }}/>
                {i === 0 ? "Original assignment" : i === rows.length - 1 ? "Cleanup" : "Attempt " + (i + 1)}
              </span>
              {i > 0 && i === rows.length - 1 && <button type="button" aria-label="Remove last attempt" onClick={removeLast} className="flex h-8 items-center gap-1 text-xs text-slate-300 hover:text-rose-300"><X size={15}/>Remove</button>}
            </div>
            {i === 0 ? <p className="break-words font-medium text-sky-100">{fight.player?.ingameName ?? "Former player"} · {fight.attacker?.name}</p> :
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <div className="min-w-0"><PlayerCombobox players={players} value={row.playerId || undefined} placeholder="Select player"
                  onSelect={value => update(i, { playerId: value || "" })} /></div>
                <div className="min-w-0"><ChampionCombobox champions={champions} value={String(row.attackerId || "")} placeholder="Select attacker"
                  onSelect={value => update(i, { attackerId: Number(value) || 0 })} /></div>
              </div>}
            <div className="flex items-end gap-2 sm:gap-3">
              <label className="w-16 shrink-0 space-y-1 text-xs text-slate-300 sm:w-20">Deaths
                <Input type="number" min={0} max={999} inputMode="numeric" value={Number.isNaN(row.death) ? "" : row.death}
                  onFocus={e => e.target.select()} onChange={e => update(i, { death: e.currentTarget.valueAsNumber })} className="h-10 bg-slate-950 text-base text-white"/>
              </label>
              {rows.length > 1 && <div className="min-w-0 flex-1 space-y-1">
                <span className="block text-xs text-slate-300">Contribution</span>
                <div className="flex items-center gap-2">
                  <input aria-label={"Attempt " + (i+1) + " credit slider"} type="range" min={0} max={100} className="h-10 w-0 min-w-0 flex-1 accent-sky-400"
                    value={row.contribution ?? Math.round(100 / rows.length)} onChange={e => change(setContribution(rows, i, e.currentTarget.valueAsNumber))}/>
                  <Input type="number" min={0} max={100} inputMode="numeric" aria-label={"Attempt " + (i+1) + " percentage"}
                    value={row.contribution ?? ""} placeholder={String(Number((100 / rows.length).toFixed(1)))} onFocus={e => e.target.select()}
                    onChange={e => {
                      if (e.target.value === "") change(rows.map(r => ({ ...r, contribution: null })));
                      else change(setContribution(rows, i, Math.min(100, Math.max(0, Math.round(e.currentTarget.valueAsNumber)))));
                    }} className="h-10 w-[4.25rem] bg-slate-950 px-2 text-center text-base text-white placeholder:text-slate-300 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"/>
                  <span className="text-sm">%</span>
                </div>
              </div>}
            </div>
          </section>)}
          {rows.length < 30 && <Button type="button" variant="outline" className="h-10 w-full border-dashed border-sky-800 text-sky-200" onClick={() => change(append(rows))}><Plus size={16}/>Add attempt</Button>}
        </div>
        <footer className="space-y-2 border-t border-slate-700 p-3">
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="flex gap-2"><Button variant="ghost" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
            <Button className="h-11 flex-1 bg-sky-300 font-bold text-slate-950 hover:bg-sky-200" onClick={save} disabled={busy || !ready}>
              {busy ? "Saving…" : rows.length === 1 ? "Restore single fight" : "Save attempts"}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  </>;
}
