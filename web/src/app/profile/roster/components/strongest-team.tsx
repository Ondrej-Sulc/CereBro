"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Image from "next/image";
import {
  ArrowRightLeft,
  Check,
  ChevronRight,
  ChevronDown,
  Crown,
  Layers3,
  Link2,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCcw,
  X,
} from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import {
  candidates,
  classList,
  classRanks,
  collectivePoints,
  estimateRank,
  recruitProgress,
  type Candidate,
  type Ratings,
} from "@/lib/strongest-team/model";
import type { CollectiveChange, CollectiveSettings } from "@/lib/strongest-team/settings";
import { search, shortlist, type Picks, type Result } from "@/lib/strongest-team/search";
import type { ProfileRosterEntry } from "../types";
import { CLASS_ICONS } from "../constants";
import s from "./strongest-team.module.css";

const TEAM_SIZE = 5;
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

function RecruitCollective({ roster }: { roster: ProfileRosterEntry[] }) {
  const { families, count, total, classPointsPerRecruit } = useMemo(() => recruitProgress(roster), [roster]);
  return (
    <details className={s.recruits}>
      <summary>
        Recruit Collective
        <span>{count}/{total} owned</span>
        <ChevronDown />
      </summary>
      <table aria-label="Recruit ownership by class">
        <thead>
          <tr>
            <th scope="col">2★ Recruits</th>
            {classList.map((cls) => (
              <th scope="col" key={cls}>
                <Image src={CLASS_ICONS[cls]} width={18} height={18} alt={cls[0] + cls.slice(1).toLowerCase()} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {families.map(({ name, classes }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {classList.map((cls) => (
                <td key={cls} aria-label={classes.includes(cls) ? "Owned" : "Missing"}>
                  {classes.includes(cls) ? <Check /> : "–"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Each recruit adds {classPointsPerRecruit} points to its class above. The limited-time Recruit Collective
        also required Service Records from Recruit Tower, so its rank can’t be calculated from your roster alone.
      </p>
    </details>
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
  playerId,
  initialCollectives = { enabled: true, overrides: {} },
}: {
  roster: ProfileRosterEntry[];
  prestige: Ratings;
  playerId: string;
  initialCollectives?: CollectiveSettings;
}) {
  const [settings, setSettings] = useCollectionState("teamCollectives", initialCollectives);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const { overrides } = settings;
  const below = !settings.enabled;

  async function saveCollectives(change: CollectiveChange) {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const response = await fetch("/api/profile/roster/collectives", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, change }),
      });
      if (response.status === 409) {
        setSaveError("Your active profile changed. Refresh before editing ranks.");
        return;
      }
      if (!response.ok) throw new Error("Save failed");
      setSettings(await response.json());
    } catch {
      setSaveError("Couldn’t save Class Collectives. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  const [picks, setPicks] = useCollectionState<Picks>("teamLocks", {});
  const [selection, setSelection] = useState<{ result: Result; index: number }>();
  const totals = useMemo(() => collectivePoints(roster), [roster]);
  const possible = useMemo(
    () => candidates(roster, prestige, classRanks(totals, overrides, below), {}),
    [roster, prestige, totals, overrides, below],
  );
  const { pool, locked } = useMemo(() => shortlist(possible, picks, TEAM_SIZE), [possible, picks]);
  const result = useTeams(pool, locked);
  const index = selection && selection.result === result ? selection.index : 0;
  const best = result?.teams[0],
    team = result?.teams[index];
  const count = Object.keys(overrides).length;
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
      <Dialog>
        <DialogTrigger className={s.settings}>
          <Layers3 />
          Class Collectives
          <span>{below ? "Off" : count ? count + " custom" : "Auto"}</span>
          <ChevronRight />
        </DialogTrigger>
        <DialogContent className={s.sheet}>
          <div className={s.row}>
            <DialogTitle>Class Collectives</DialogTitle>
            {count > 0 && !below && (
              <button className={s.reset} aria-label="Reset to auto" disabled={saving} onClick={() => saveCollectives({ reset: true })}>
                <RotateCcw />
                Reset
              </button>
            )}
            <DialogClose aria-label="Close">
              <X />
            </DialogClose>
          </div>
          <div className={s.scroll}>
            <DialogDescription>
              Tap a class to change its rank. Changes save to this profile.
            </DialogDescription>
            <button
              className={s.bonuses}
              role="switch"
              aria-checked={!below}
              aria-label="Use class bonuses"
              disabled={saving}
              onClick={() => saveCollectives({ enabled: below })}
            >
              <span>
                Use class bonuses
                <small>Turn off if you’re below Cavalier.</small>
              </span>
              <span className={s.switchTrack} />
            </button>
            <div className={s.classes}>
              {classList.map((cls) => {
                const points = totals[cls] ?? 0;
                const auto = estimateRank(points);
                const title = cls[0] + cls.slice(1).toLowerCase();
                const manual = overrides[cls];
                const rank = below ? 0 : (manual ?? auto.rank);
                return (
                  <label
                    key={cls}
                    className={s.collective}
                    data-custom={!below && manual != null}
                    style={{ "--class": getChampionClassColors(cls).color } as CSSProperties}
                  >
                    <span className={s.className}>
                      <Image src={CLASS_ICONS[cls]} width={24} height={24} alt="" />
                      {title}
                      <ChevronDown />
                    </span>
                    <span className={s.rank}>
                      {rank ? "Rank " + rank : "Off"}
                      {!below && <small>{manual != null ? "Custom" : auto.estimated ? "Est." : "Auto"}</small>}
                    </span>
                    <small>{fmt(points)} pts</small>
                    <select
                      aria-label={title + " active rank"}
                      disabled={below || saving}
                      value={below ? "0" : (manual ?? "")}
                      onChange={(e) => saveCollectives({
                        className: cls,
                        rank: e.target.value === "" ? null : Number(e.target.value),
                      })}
                    >
                      <option value="">
                        Auto · {auto.estimated ? "Ranks " + auto.min + "–" + auto.max : "Rank " + auto.rank}
                      </option>
                      <option value="0">Off</option>
                      {Array.from({ length: 25 }, (_, i) => (
                        <option value={i + 1} key={i}>
                          Rank {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
            <RecruitCollective roster={roster} />
          </div>
          {saveError && <p className={s.saveError} role="alert">{saveError}</p>}
          <div className={s.bottom}>
            <span aria-live="polite">
              <small>Estimated team PI</small>
              {!result ? "Comparing…" : best ? fmt(best.total) : "Too few champions"}
            </span>
            <DialogClose disabled={saving}>
              <Check />
              {saving ? "Saving…" : "Done"}
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      {saveError && <p className={s.saveError}>{saveError}</p>}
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
                      onClick={() => toggleLock(c.entry.id)}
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
                {locked > 0 && (
                  <button onClick={() => setPicks({})}>
                    <RotateCcw />
                    Clear locks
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
          Solo PI comes from your roster. When missing, we use prestige or base stats with class bonuses.
          This can miss masteries, relics and other account bonuses.
        </p>
        <p>
          Automatic Class Collective ranks count only the highest rarity you own for each champion and
          assume you claimed every upgrade. “Est.” marks a rank based on an estimated threshold.
        </p>
        <p>
          Synergy PI uses max-level stats for your rank, ascension and Class Collectives. Only synergies
          affecting PI are listed. Rounding and the December 2026 catalog can affect close results. A higher
          PI doesn’t guarantee a better matchup.
        </p>
        {missing > 0 && <p>{missing} owned 6★ or 7★ entries lack rating data and were skipped.</p>}
      </details>
    </section>
  );
}
