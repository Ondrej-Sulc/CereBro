"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Image from "next/image";
import {
  ArrowRightLeft,
  Check,
  ChevronRight,
  CircleOff,
  Crown,
  Layers3,
  Link2,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import {
  candidates,
  classList,
  classRanks,
  collectivePoints,
  estimateRank,
  type Candidate,
  type Ranks,
  type Ratings,
} from "@/lib/strongest-team/model";
import { search, shortlist, type Picks, type PickMode, type Result } from "@/lib/strongest-team/search";
import type { ProfileRosterEntry } from "../types";
import { CLASS_ICONS } from "../constants";
import s from "./strongest-team.module.css";

const fmt = (n: number) => n.toLocaleString("en-US");
const name = (c: Candidate) => c.entry.champion.name;
const label = (c: Candidate) => name(c) + " " + c.entry.stars + "★";
const tint = (c: Candidate) =>
  ({ "--class": getChampionClassColors(c.entry.champion.class).color }) as CSSProperties;

function Portrait({ c, large = false }: { c: Candidate; large?: boolean }) {
  return (
    <Image
      alt=""
      src={getChampionImageUrlOrPlaceholder(c.entry.champion.images, large ? "full" : "64")}
      width={large ? 200 : 44}
      height={large ? 200 : 44}
      unoptimized
    />
  );
}

function useTeams(pool: Candidate[], locked: number, size: number) {
  const job = useMemo(() => ({ pool, locked, size }), [pool, locked, size]);
  const [finished, setFinished] = useState<{ job: typeof job; result: Result }>();
  useEffect(() => {
    const iter = search(job.pool, job.locked, job.size);
    let timer: number;
    function step() {
      const start = performance.now();
      do {
        const batch = iter.next();
        if (batch.done) {
          setFinished({ job, result: batch.value });
          return;
        }
      } while (performance.now() - start < 10);
      timer = window.setTimeout(step, 0);
    }
    timer = window.setTimeout(step, 0);
    return () => window.clearTimeout(timer);
  }, [job]);
  return finished?.job === job ? finished.result : null;
}

function SoloInput({ c, change }: { c: Candidate; change: (value?: number) => void }) {
  const [value, setValue] = useState(String(c.solo));
  const valid = value === "" || /^[1-9]\d{0,5}$/.test(value);
  return (
    <label className={s.inputLabel}>
      <input
        aria-label={label(c) + " solo PI"}
        type="text"
        inputMode="numeric"
        maxLength={6}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => {
          if (!valid || (value === "" && c.source !== "entered")) setValue(String(c.solo));
          else if (value !== String(c.solo)) change(value ? Number(value) : undefined);
        }}
        aria-invalid={!valid}
      />
      <small>
        {!valid
          ? "Invalid PI"
          : c.source === "estimated"
            ? "Est. PI"
            : c.source === "entered"
              ? "Manual PI"
              : "Roster PI"}
      </small>
    </label>
  );
}

export default function StrongestTeam({
  roster,
  prestige,
}: {
  roster: ProfileRosterEntry[];
  prestige: Ratings;
}) {
  const [overrides, setOverrides] = useCollectionState<Ranks>("teamRanks", {});
  const [below, setBelow] = useCollectionState("teamLocked", false);
  const [edits, setEdits] = useCollectionState<Ratings>("teamSolo", {});
  const [picks, setPicks] = useCollectionState<Picks>("teamPicks", {});
  const [panel, setPanel] = useState<"champions" | "collectives" | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(24);
  const [selection, setSelection] = useState<{ result: Result; index: number }>();
  const totals = useMemo(() => collectivePoints(roster), [roster]);
  const possible = useMemo(
    () => candidates(roster, prestige, classRanks(totals, overrides, below), edits),
    [roster, prestige, totals, overrides, below, edits],
  );
  const [size, setSize] = useCollectionState("teamSize", Math.max(2, Math.min(5, possible.length)));
  const { pool, locked } = useMemo(() => shortlist(possible, picks, size), [possible, picks, size]);
  const result = useTeams(pool, locked, size);
  const index = selection && selection.result === result ? selection.index : 0;
  const best = result?.teams[0],
    team = result?.teams[index];
  const excluded = possible.filter((c) => picks[c.entry.id] === "exclude").length;
  const count = Object.keys(overrides).length;
  const matches =
    panel === "champions"
      ? possible.filter((c) =>
          (name(c) + " " + c.entry.champion.class + " " + c.entry.stars + "★")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
      : [];
  function toggle(id: string, mode: PickMode) {
    const next = { ...picks };
    if (next[id] === mode) delete next[id];
    else next[id] = mode;
    setPicks(next);
  }
  function changePI(id: string, value?: number) {
    const next = { ...edits };
    if (value) next[id] = value;
    else delete next[id];
    setEdits(next);
  }
  function openChampions() {
    setQuery("");
    setShown(24);
    setPanel("champions");
  }
  const missing =
    roster.filter((r) => !r.isUnowned && r.champion.isPlayable !== false && r.stars >= 6).length -
    possible.length;
  return (
    <section className={s.root} aria-label="Strongest team">
      <div className={s.tools}>
        <div className={s.size} role="group" aria-label="Team size">
          <span>Team size</span>
          {[2, 3, 4, 5].map((n) => (
            <button key={n} aria-pressed={size === n} disabled={n < locked} onClick={() => setSize(n)}>
              {n}
            </button>
          ))}
        </div>
        <div className={s.actions}>
          <button onClick={openChampions}>
            <SlidersHorizontal />
            Champions{locked + excluded > 0 ? " · " + (locked + excluded) : ""}
          </button>
          <button onClick={() => setPanel("collectives")}>
            <Layers3 />
            Collectives{below ? " · Off" : count ? " · " + count : ""}
          </button>
        </div>
      </div>
      <div className={s.layout} aria-busy={!result}>
        {!result ? (
          <div className={s.empty} role="status">
            Comparing teams…
          </div>
        ) : !team || !best ? (
          <div className={s.empty}>
            <h3>{possible.length < 2 ? "Add two rated champions" : "Choose a smaller team"}</h3>
            <p>
              {pool.length} available for {size} spots. Team search supports 6★ and 7★ champions with a known
              build.
            </p>
            {excluded > 0 && <button onClick={() => setPicks({})}>Clear locks and exclusions</button>}
          </div>
        ) : (
          <>
            <div className={s.main}>
              <div className={s.headline}>
                <div aria-live="polite">
                  <span className={s.eyebrow}>
                    {index ? "Lineup " + (index + 1) : "Best lineup"} · Estimated PI
                  </span>
                  <h2>{fmt(team.total)}</h2>
                </div>
                <div className={s.addition}>
                  <span>{fmt(team.solo)} solo PI</span>
                  <strong>+{fmt(team.total - team.solo)} synergy PI</strong>
                </div>
              </div>
              <div className={s.lineup}>
                {team.members.map((c, i) => {
                  const held = picks[c.entry.id] === "lock";
                  return (
                    <button
                      key={c.tier}
                      style={tint(c)}
                      onClick={() => toggle(c.entry.id, "lock")}
                      aria-pressed={held}
                      aria-label={
                        (held ? "Unlock " : "Lock ") + label(c) + ", " + fmt(c.solo + team.gains[i]) + " PI"
                      }
                    >
                      <span className={s.art}>
                        <Portrait c={c} large />
                        <span className={s.pin}>{held ? <LockKeyhole /> : <LockKeyholeOpen />}</span>
                        <span className={s.build}>
                          {c.entry.stars}★ R{c.entry.rank}
                          {c.entry.ascensionLevel > 0 ? " A" + c.entry.ascensionLevel : ""}
                        </span>
                      </span>
                      <span className={s.name} title={name(c)}>
                        {name(c)}
                      </span>
                      <b>
                        {c.source === "estimated" ? "~" : ""}
                        {fmt(c.solo + team.gains[i])}
                      </b>
                      <span className={s.gain}>+{fmt(team.gains[i])}</span>
                    </button>
                  );
                })}
              </div>
              <div className={s.hint}>
                <span>
                  Tap a champion to {locked ? "lock or release" : "lock"} them.
                  {team.members.some((c) => c.source === "estimated") ? " ~ Estimated solo PI." : ""}
                </span>
                {locked + excluded > 0 && (
                  <button onClick={() => setPicks({})}>
                    <RotateCcw />
                    Clear picks
                  </button>
                )}
              </div>
              <h3 className={s.sectionTitle}>
                <Link2 />
                PI synergies
              </h3>
              {team.active.length === 0 && <p>No known PI bonuses for this lineup.</p>}
              {team.active.map((a, i) => (
                <div className={s.activation} key={i}>
                  <span className={s.duo}>
                    <Portrait c={a.owner} />
                    <Portrait c={a.partner} />
                  </span>
                  <div>
                    <strong>{a.name}</strong>
                    <small>
                      {label(a.owner)} + {label(a.partner)}
                    </small>
                  </div>
                  <b>+{fmt(a.gain)}</b>
                </div>
              ))}
            </div>
            <aside className={s.compare}>
              <h3>Compare lineups</h3>
              <p>
                {fmt(result.count)} possible {result.count === 1 ? "team" : "teams"} · {result.poolSize}{" "}
                champions
              </p>
              {result.teams.map((t, i) => {
                const incoming = t.members.filter((c) => !best.members.includes(c));
                const outgoing = best.members.filter((c) => !t.members.includes(c));
                return (
                  <button
                    className={s.alternative}
                    key={i}
                    aria-pressed={index === i}
                    onClick={() => setSelection({ result, index: i })}
                  >
                    <span className={s.swapIcon}>{i ? <Portrait c={incoming[0]} /> : <Crown />}</span>
                    <span>
                      <strong>{i ? incoming.map(label).join(" + ") : "Highest PI"}</strong>
                      <small>{i ? "For " + outgoing.map(label).join(" + ") : "With your selections"}</small>
                    </span>
                    <span>
                      <b>{fmt(t.total)}</b>
                      <small>{i ? fmt(t.total - best.total) + " PI" : "Best"}</small>
                    </span>
                  </button>
                );
              })}
              {result.baseline && (
                <div className={s.baseline}>
                  <span>
                    <ArrowRightLeft />
                    vs. highest solo picks
                  </span>
                  <strong>+{fmt(best.total - result.baseline.total)} PI</strong>
                  <p>
                    Best lineup compared with the top {size} solo picks in this search, including their
                    synergies and your locks.
                  </p>
                </div>
              )}
            </aside>
          </>
        )}
      </div>
      <details className={s.about}>
        <summary>
          How estimates work <ChevronRight />
        </summary>
        <p>
          We start with your highest rank and one rank below, going lower if needed to fill the team. We count
          6★ R5 alongside 7★ R1, or 7★ R2 if ascended. Lock any rated 6★ or 7★ to include them. Different
          rarities can team up.
        </p>
        <p>
          Solo PI comes from your roster or a manual entry. When missing, we use prestige or base stats with
          class bonuses. This can miss masteries, relics and other account bonuses. Use Champions to enter the
          PI shown outside a team.
        </p>
        <p>
          Synergy PI uses max-level stats for your rank, ascension and Class Collectives. Only synergies
          affecting PI are listed. Rounding and the December 2026 catalog can affect close results. A higher
          PI doesn’t guarantee a better matchup.
        </p>
        {missing > 0 && <p>{missing} owned 6★ or 7★ entries lack rating data and were skipped.</p>}
      </details>

      <Dialog
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <DialogContent className={s.sheet}>
          <div className={s.sheetHeader}>
            <div className={s.row}>
              <DialogTitle>{panel === "champions" ? "Choose champions" : "Class Collectives"}</DialogTitle>
              <DialogClose aria-label="Close">
                <X />
              </DialogClose>
            </div>
            <DialogDescription className={s.explain}>
              {panel === "champions"
                ? "Lock a pick, exclude a champion or correct solo PI. Changes apply only to this team search."
                : "Auto uses your full roster and assumes you claimed every upgrade. Choose the rank active in game to override it."}
            </DialogDescription>
          </div>
          {panel === "champions" ? (
            <>
              <div className={s.search}>
                <Search />
                <input
                  placeholder="Find a champion or class"
                  aria-label="Search champions"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setShown(24);
                  }}
                />
                {query && (
                  <button aria-label="Clear search" onClick={() => setQuery("")}>
                    <X />
                  </button>
                )}
              </div>
              <div className={s.scroll} key={query}>
                <div className={s.row}>
                  <small>
                    {locked}/{size} locked · {excluded} excluded
                  </small>
                  <button
                    onClick={() => {
                      setPicks({});
                      setEdits({});
                    }}
                  >
                    <RotateCcw />
                    Reset picks & PI
                  </button>
                </div>
                {matches.slice(0, shown).map((c) => {
                  const id = c.entry.id,
                    held = picks[id] === "lock",
                    out = picks[id] === "exclude";
                  return (
                    <div key={id} className={s.option} data-out={out}>
                      <Portrait c={c} />
                      <div>
                        <strong>{name(c)}</strong>
                        <small>
                          {c.entry.stars}★ R{c.entry.rank} · Sig {c.entry.sigLevel}
                          {!out && !pool.includes(c) && locked < size && " · Lock to include"}
                        </small>
                      </div>
                      <SoloInput c={c} change={(v) => changePI(id, v)} key={c.solo + c.source} />
                      <button
                        aria-pressed={held}
                        aria-label={"Lock " + label(c)}
                        title="Lock into team"
                        disabled={!held && locked >= size}
                        onClick={() => toggle(id, "lock")}
                      >
                        {held ? <LockKeyhole /> : <LockKeyholeOpen />}
                      </button>
                      <button
                        aria-pressed={out}
                        aria-label={"Exclude " + label(c)}
                        title="Exclude from search"
                        onClick={() => toggle(id, "exclude")}
                      >
                        <CircleOff />
                      </button>
                    </div>
                  );
                })}
                {!matches.length && <p>No matching 6★ or 7★ champions.</p>}
                {matches.length > shown && (
                  <button className={s.more} onClick={() => setShown(shown + 24)}>
                    Show more · {matches.length - shown} remaining
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className={s.row}>
                <label>
                  <input type="checkbox" checked={below} onChange={(e) => setBelow(e.target.checked)} /> Below
                  Cavalier
                </label>
                <button disabled={!count} onClick={() => setOverrides({})}>
                  <RotateCcw />
                  Reset ranks
                </button>
              </div>
              <div className={s.scroll}>
                {classList.map((cls) => {
                  const points = totals[cls] ?? 0;
                  const auto = estimateRank(points);
                  const title = cls[0] + cls.slice(1).toLowerCase();
                  return (
                    <div className={s.collective} key={cls}>
                      <Image src={CLASS_ICONS[cls]} width={26} height={26} alt="" />
                      <div>
                        <strong>{title}</strong>
                        <small>
                          {fmt(points)} pts{auto.estimated ? " · R" + auto.min + "–" + auto.max : ""}
                        </small>
                      </div>
                      <select
                        aria-label={title + " active rank"}
                        disabled={below}
                        value={below ? "0" : (overrides[cls] ?? "")}
                        onChange={(e) => {
                          const next = { ...overrides };
                          if (e.target.value === "") delete next[cls];
                          else next[cls] = Number(e.target.value);
                          setOverrides(next);
                        }}
                      >
                        <option value="">
                          Auto · {auto.estimated ? "~" : ""}R{auto.rank}
                        </option>
                        <option value="0">Off</option>
                        {Array.from({ length: 25 }, (_, i) => (
                          <option value={i + 1} key={i}>
                            Rank {i + 1}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
                <p>
                  ~ marks an inferred rank. Six thresholds are estimated. Only the highest owned rarity counts
                  for each champion. Below Cavalier disables class bonuses.
                </p>
              </div>
            </>
          )}
          <div className={s.bottom}>
            <span aria-live="polite">
              {!result ? "Comparing…" : best ? fmt(best.total) + " estimated PI" : "Too few champions"}
            </span>
            <DialogClose>
              <Check />
              Done
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
