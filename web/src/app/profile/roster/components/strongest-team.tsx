"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Image from "next/image";
import {
  ArrowRightLeft,
  ChevronRight,
  Crown,
  Link2,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCcw,
} from "lucide-react";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import {
  candidates,
  type Candidate,
  type Ratings,
} from "@/lib/strongest-team/model";
import type { Ranks } from "@/lib/strongest-team/settings";
import { search, shortlist, type Picks, type Result } from "@/lib/strongest-team/search";
import type { ProfileRosterEntry } from "../types";
import s from "./strongest-team.module.css";

const TEAM_SIZE = 5;
const fmt = (n: number) => n.toLocaleString("en-US");
const delta = (n: number) => (n >= 0 ? "+" : "") + fmt(n);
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

function useTeams(pool: Candidate[], locked: number) {
  const job = useMemo(() => ({ pool, locked }), [pool, locked]);
  const [finished, setFinished] = useState<{ job: typeof job; result: Result }>();
  useEffect(() => {
    const iter = search(job.pool, job.locked, TEAM_SIZE);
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

export default function StrongestTeam({
  roster,
  prestige,
  ranks,
}: {
  roster: ProfileRosterEntry[];
  prestige: Ratings;
  ranks: Ranks;
}) {
  const [picks, setPicks] = useCollectionState<Picks>("teamLocks", {});
  const [selection, setSelection] = useState<{ result: Result; index: number }>();
  const possible = useMemo(() => candidates(roster, prestige, ranks, {}), [roster, prestige, ranks]);
  const { pool, locked } = useMemo(() => shortlist(possible, picks, TEAM_SIZE), [possible, picks]);
  const result = useTeams(pool, locked);
  const index = selection && selection.result === result ? selection.index : 0;
  const best = result?.teams[0],
    team = result?.teams[index];
  const partial = team?.unknownGains.some(Boolean);
  const incomplete = pool.filter((c) => c.hp == null);
  function toggleLock(id: string) {
    const next = { ...picks };
    if (next[id]) delete next[id];
    else next[id] = "lock";
    setPicks(next);
  }
  const missing =
    roster.filter((r) => !r.isUnowned && r.champion.isPlayable !== false && r.stars >= 6).length -
    possible.length;
  return (
    <section className={s.root} aria-label="Strongest team">
      <div className={s.layout} aria-busy={!result}>
        {!result ? (
          <div className={s.empty} role="status">
            Comparing teams…
          </div>
        ) : !team || !best ? (
          <div className={s.empty}>
            <h3>
              {pool.length} of {TEAM_SIZE} champions available
            </h3>
            <p>Add more 6★ or 7★ champions with a known build to your roster.</p>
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
                  <strong>{delta(team.total - team.solo)} {partial ? "known " : ""}synergy PI</strong>
                </div>
              </div>
              <div className={s.lineup}>
                {team.members.map((c, i) => {
                  const held = picks[c.entry.id] === "lock";
                  return (
                    <button
                      key={c.tier}
                      style={tint(c)}
                      onClick={() => toggleLock(c.entry.id)}
                      aria-pressed={held}
                      aria-label={
                        (held ? "Unlock " : "Lock ") + label(c) + ", " + fmt(c.solo + team.gains[i]) + " PI" +
                        (team.unknownGains[i] ? ", bonus unknown" : "")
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
                      <span className={s.gain}>{team.unknownGains[i] ? "?" : delta(team.gains[i])}</span>
                    </button>
                  );
                })}
              </div>
              <div className={s.hint}>
                <span>
                  Tap a champion to {locked ? "lock or release" : "lock"} them.
                  {team.members.some((c) => c.source === "estimated") ? " ~ Estimated solo PI." : ""}
                </span>
                {locked > 0 && (
                  <button onClick={() => setPicks({})}>
                    <RotateCcw />
                    Clear locks
                  </button>
                )}
              </div>
              {partial && (
                <p className={s.notice}>
                  Bonus PI for {team.members.filter((_, i) => team.unknownGains[i]).map(label).join(", ")} is
                  unknown. The total includes only bonuses we can calculate.
                </p>
              )}
              {team.members.some(c => c.missingTier) && (
                <p className={s.notice}>Some champion links are missing. This lineup may have more synergies.</p>
              )}
              {team.members.some(c => c.hp == null && c.source === "estimated") && (
                <p className={s.notice}>Some estimates use prestige alone. Add roster PI to include account bonuses.</p>
              )}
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
                  <b>{a.partial ? (a.gain ? delta(a.gain) + " known" : "Unknown") : delta(a.gain)}</b>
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
                      <small>{i ? fmt(t.total - best.total) + " PI" : "Best"}{t.unknownGains.some(Boolean) && " · Partial"}</small>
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
                    Best lineup compared with the top {TEAM_SIZE} solo picks in this search, including their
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
          6★ R5 alongside 7★ R1, or 7★ R2 if ascended. Different rarities can team up.
        </p>
        <p>
          Solo PI comes from your roster. When missing, we use prestige or base stats and add class bonuses where possible.
          This can miss masteries, relics and other account bonuses.
        </p>
        <p>
          Synergy PI uses max-level stats for your rank, ascension and Class Collectives. Only synergies
          affecting PI are listed. Rounding and the December 2026 catalog can affect close results. A higher
          PI doesn’t guarantee a better matchup.
        </p>
        {incomplete.length > 0 && (
          <p>
            Missing rating components for {incomplete.map(label).join(", ")}. These champions can still
            activate bonuses for teammates. We skip any gains we can’t calculate, which may affect the order.
          </p>
        )}
        {missing > 0 && <p>{missing} owned 6★ or 7★ entries lack rating data and were skipped.</p>}
      </details>
    </section>
  );
}
