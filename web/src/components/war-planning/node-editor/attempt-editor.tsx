"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { Check, Minus, Pencil, Plus, RotateCcw, ShieldCheck, Skull, Swords, Trash2, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import type { WarPlannerChampion } from "@/types/champion";
import type { FightWithNode, PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import { attemptLabel, creditLabel, setContribution, type AttemptInput } from "@cerebro/core/domain/war-attempts";
import { saveWarAttempts } from "@/app/planning/attempt-actions";
import { getChampionImageUrl } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { useToast } from "@/hooks/use-toast";
import styles from "./attempt-editor.module.css";

const colors = ["#56ccff", "#a78bfa", "#34d399", "#fbbf24"];

type Props = {
  fight: FightWithNode;
  players: PlayerWithRoster[];
  champions: WarPlannerChampion[];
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

function identityColor(index: number) {
  return { "--accent-color": colors[index % colors.length] } as CSSProperties;
}

function Fighter({ name, attacker }: { name: string; attacker: Pick<WarPlannerChampion, "name" | "class" | "images"> | null }) {
  const color = getChampionClassColors(attacker?.class).color;
  return <div className={styles.fighter}>
    {attacker && <Image width={46} height={46} alt="" unoptimized src={getChampionImageUrl(attacker.images, "64")}
      style={{ borderColor: color }} />}
    <div><strong>{name}</strong>
      <span style={{ color: `color-mix(in srgb, ${color} 60%, white)` }}>{attacker?.name}</span>
    </div>
  </div>;
}

export function DeathCounter({ index, death, onChange }: { index?: number; death: number; onChange: (value: number) => void }) {
  const label = index == null ? "" : "Attempt " + (index + 1) + " ";
  const count = Number.isNaN(death) ? 0 : death;
  return <div className={styles.counter}>
    <button type="button" aria-label={label + "remove death"} disabled={count <= 0}
      onClick={() => onChange(count - 1)}><Minus size={16} /></button>
    <input type="number" id={index == null ? "deaths" : undefined} aria-label={index == null ? undefined : label + "deaths"}
      min={0} max={999} inputMode="numeric" value={Number.isNaN(death) ? "" : death} onFocus={e => e.target.select()}
      onBlur={() => { if (Number.isNaN(death)) onChange(0); }}
      onChange={e => onChange(e.currentTarget.valueAsNumber)} />
    <button type="button" aria-label={label + "add death"} disabled={count >= 999}
      onClick={() => onChange(count + 1)}><Plus size={16} /></button>
  </div>;
}

function CreditSplit({ rows, names, change }: {
  rows: AttemptInput[];
  names: string[];
  change: (rows: AttemptInput[]) => void;
}) {
  // Deleting digits while typing a new share must not reset other players' shares.
  const [cleared, setCleared] = useState<number | null>(null);
  const estimated = rows[0].contribution == null;
  const estimate = Number((100 / rows.length).toFixed(1));
  const reset = () => change(rows.map(row => ({ ...row, contribution: null })));
  const pair = rows.length === 2;
  return <section className={styles.credit} aria-label="Fight credit">
    <div className={styles.creditHeading}>
      <h3>Fight credit</h3>
      {estimated ? <span>Equal split · Estimated</span> :
        <button type="button" onClick={reset}><RotateCcw size={14} />Reset to equal</button>}
    </div>
    <div className={pair ? styles.pair : styles.shares}>
      {rows.map((row, i) => <label key={row.id ?? i} style={identityColor(i)}>
        <span title={names[i]}>{names[i]}</span>
        <span className={styles.percentage}>
          <input type="number" min={0} max={100} inputMode="numeric" aria-label={"Attempt " + (i+1) + " percentage"}
            value={cleared === i ? "" : row.contribution ?? ""} placeholder={estimated ? String(estimate) : undefined}
            onFocus={e => e.target.select()} onBlur={() => setCleared(null)}
            onChange={e => {
              if (e.target.value === "") { setCleared(i); return; }
              setCleared(null);
              change(setContribution(rows, i, Math.min(100, Math.max(0, Math.round(e.currentTarget.valueAsNumber)))));
            }} />%
        </span>
      </label>)}
    </div>
    {pair ? <input type="range" min={0} max={100} className={styles.range} aria-label="First attempt share"
      value={rows[0].contribution ?? 50}
      aria-valuetext={names[0] + " " + (rows[0].contribution ?? 50) + "%, " + names[1] + " " + (rows[1].contribution ?? 50) + "%"}
      style={{ "--share": (rows[0].contribution ?? 50) + "%" } as CSSProperties}
      onChange={e => change(setContribution(rows, 0, e.currentTarget.valueAsNumber))} /> : <CreditBar rows={rows} />}
  </section>;
}

function CreditBar({ rows }: { rows: { contribution?: number | null }[] }) {
  return <div className={styles.bar} aria-hidden>
    {rows.map((row, i) => <span key={i} style={{ width: (row.contribution ?? 100 / rows.length) + "%", backgroundColor: colors[i % colors.length] }} />)}
  </div>;
}

function SharedFight({ saved, children }: { saved: FightWithNode[]; children: React.ReactNode }) {
  const total = saved.reduce((sum, f) => sum + f.death, 0);
  return <section className={styles.summary}>
    <div className={styles.summaryHeading}>
      <strong><Swords size={16} />Shared fight</strong>
      <span><Skull size={14} />{total} {total === 1 ? "death" : "deaths"}</span>
    </div>
    <CreditBar rows={saved} />
    {saved.map((f, i) => <div key={f.id} className={styles.summaryRow} style={identityColor(i)}>
      <Fighter name={f.player?.ingameName ?? "Former player"} attacker={f.attacker} />
      <div>
        <b>{creditLabel(f)}</b>
        <small>{attemptLabel(f)} · {f.death} {f.death === 1 ? "death" : "deaths"}</small>
      </div>
    </div>)}
    {saved[0].contribution == null && <p>Estimated equal split</p>}
    {children}
  </section>;
}

export function AttemptEditor({ fight, champions, players, readOnly, pendingDeath, onSaved }: Props) {
  const { toast } = useToast();
  // Keep the original revision while the planner polls in the background.
  const [draft, setDraft] = useState<Parameters<typeof saveWarAttempts>[0] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = [fight, ...(fight.attempts ?? [])];
  const shared = saved.length > 1;
  const rows = draft?.attempts ?? [];
  const estimated = rows[0]?.contribution == null;
  const ready = rows.every(row => row.playerId && row.attackerId && Number.isInteger(row.death) && row.death >= 0 && row.death <= 999);
  if (!shared && (readOnly || !fight.attackerId || !fight.playerId || !fight.defenderId)) return null;

  function open() {
    setEditing(null);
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
    setEditing(null);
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
  function role(index: number) {
    if (index === 0) return "First attempt";
    return index === rows.length - 1 ? "Cleanup" : "Attempt " + (index + 1);
  }
  const participants = rows.map((row, i) => {
    const current = saved[i];
    return {
      player: current?.playerId === row.playerId ? current.player : players.find(p => p.id === row.playerId),
      attacker: current?.attackerId === row.attackerId ? current.attacker : champions.find(c => c.id === row.attackerId),
    };
  });

  const action = !readOnly && <button type="button" className={styles.attemptAction} onClick={open} disabled={pendingDeath}>
    {shared ? <><Pencil size={14}/>Edit attempts</> : <><Plus size={16}/>Add attempt</>}
  </button>;
  return <>
    {shared ? <SharedFight saved={saved}>{action}</SharedFight> : action}
    <Dialog open={!!draft} onOpenChange={val => { if (!val && !busy) setDraft(null); }}>
      <DialogContent data-attempt-editor="" className="flex max-h-[94dvh] w-[calc(100%-1rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-2xl border-[#304665] bg-[#0b1425] p-0 text-slate-100 focus:outline-none sm:rounded-2xl"
        onOpenAutoFocus={event => { event.preventDefault(); (event.target as HTMLElement).focus(); }}
        onPointerDownOutside={event => event.preventDefault()}>
        <header className={styles.banner}>
          {fight.defender && <Image src={getChampionImageUrl(fight.defender.images, "128")} width={128} height={128} alt="" unoptimized />}
          <DialogTitle className="text-2xl font-bold leading-tight">
            <span className={styles.eyebrow}><Swords size={16}/>Node {fight.node.nodeNumber}<i/>Fight attempts</span>
            {fight.defender?.name}
          </DialogTitle>
          <DialogDescription className="sr-only">Record each attack and its deaths without changing the original assignment. Enter percentages to adjust the estimated split.</DialogDescription>
          <DialogClose aria-label="Close attempts" className={styles.close} disabled={busy}><X size={19}/></DialogClose>
        </header>
        <div className={styles.scroll}>
          <div className={styles.timeline}>
            {rows.map((row, i) => {
              const { player, attacker } = participants[i];
              const selecting = i > 0 && (i === editing || !row.playerId || !row.attackerId);
              return <section key={row.id ?? i} className={styles.attempt} style={identityColor(i)} aria-label={role(i)}>
                <span className={styles.number} aria-hidden>{i + 1}</span>
                <div className={styles.role}>
                  <h3>{role(i)}</h3>
                  {i === editing && player && attacker &&
                    <button type="button" aria-label="Done editing attacker" onClick={() => setEditing(null)}><Check size={16}/></button>}
                  {i > 0 && i === rows.length - 1 &&
                    <button type="button" className={styles.remove} aria-label="Remove last attempt" title="Remove last attempt" onClick={removeLast}><Trash2 size={15}/></button>}
                </div>
                {selecting ? <div className={styles.choices}>
                  <div>
                    {!row.playerId && <UserRound size={17} />}
                    <PlayerCombobox players={players} value={row.playerId || undefined} placeholder="Select player"
                      panel={{ title: "Choose player", icon: <UserRound size={17}/>, tone: "violet", detail: role(i), align: "center" }}
                      className={styles.picker} attackerId={row.attackerId || undefined}
                      onSelect={value => update(i, { playerId: value || "" })} />
                  </div>
                  <div>
                    {!row.attackerId && <Swords size={17} />}
                    <ChampionCombobox champions={champions} value={String(row.attackerId || "")} placeholder="Select attacker"
                      panel={{ title: "Choose attacker", icon: <Swords size={17}/>, tone: "violet", detail: player?.ingameName ?? role(i), align: "center" }}
                      className={styles.picker}
                      onSelect={value => update(i, { attackerId: Number(value) || 0 })} />
                  </div>
                </div> : <div className={styles.identity}>
                  <Fighter name={player?.ingameName ?? "Former player"} attacker={attacker ?? null} />
                  {i > 0 && <button type="button" aria-label={"Change player or attacker for attempt " + (i+1)}
                    title="Change player or attacker" onClick={() => setEditing(i)}><Pencil size={15}/></button>}
                </div>}
                <div className={styles.deaths}>
                  <span><Skull size={14} /><span>Deaths</span></span>
                  <DeathCounter index={i} death={row.death} onChange={death => update(i, { death })} />
                </div>
              </section>;
            })}
            {rows.length < 30 && <button type="button" className={styles.add} onClick={() => change(append(rows))}>
              <Plus size={17}/>Add attempt
            </button>}
          </div>
          {rows.length > 1 && <CreditSplit rows={rows} names={participants.map(({ player }, i) => player?.ingameName ?? role(i))} change={change} />}
        </div>
        <footer className={styles.footer}>
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div>
            <span><ShieldCheck size={16}/>Plan stays unchanged</span>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="button" className="h-11 rounded-lg bg-sky-300 px-5 font-bold text-slate-950 hover:bg-sky-200 disabled:bg-[#243f60] disabled:text-[#aac5df] disabled:opacity-100" onClick={save} disabled={busy || !ready}>
              <Check size={17} />{busy ? "Saving…" : rows.length === 1 ? "Restore single fight" : "Save attempts"}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  </>;
}
