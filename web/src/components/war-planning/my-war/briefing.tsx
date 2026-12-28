import type { ReactNode } from "react";
import type { NodeModifier } from "@prisma/client";
import { Play, Route, ShieldAlert, Star, StickyNote, Swords, UsersRound, X, Zap } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { bestRosterEntry, type BriefingChampion, type briefingTeam, type RosterInfo } from "@/lib/war-briefing";
import type { MatchVideo } from "@/lib/data/my-war";
import { warVideoHref } from "@/lib/war-video-time";
import { Portrait } from "./summary";
import type { MasteryCheck, MasteryRequirement } from "@/lib/masteries/war";
import { MasteryAdvice, FightMasteries } from "../mastery-check";
import styles from "./briefing.module.css";

type Fight = {
  id: string;
  node: number;
  battlegroup: number;
  route: string;
  attacker: BriefingChampion | null;
  defender: BriefingChampion | null;
  notes: string | null;
  masteryRequirements?: MasteryRequirement[];
  modifiers: NodeModifier[];
  prefights: { name: string; provider: string | null }[];
};

type BriefingProps = {
  fights: Fight[];
  masteryCheck?: MasteryCheck;
  team: ReturnType<typeof briefingTeam>;
  roster: RosterInfo[];
  conflicts: { id: number }[];
  prefights: { champion: BriefingChampion; node: number; battlegroup: number; target: string | null }[];
  videos: Map<string, MatchVideo[]> | "loading" | "error";
  multipleGroups?: boolean;
  selectedId?: string;
  planner?: boolean;
  teamLimit?: number;
  onRemoveExtra?: (id: string) => void;
  children?: ReactNode;
};

function Name({ champion, fallback }: { champion: BriefingChampion | null; fallback?: string }) {
  if (!champion) return <span className={styles.muted}>{fallback}</span>;
  const color = getChampionClassColors(champion.class).color;
  return <strong style={{ color: `color-mix(in srgb, ${color} 58%, white)` }}>{champion.name}</strong>;
}

function Rank({ entry }: { entry: RosterInfo }) {
  return (
    <span className={styles.rank}>
      <span className={entry.isAwakened ? "text-slate-200" : "text-yellow-400"}>
        {entry.stars}<Star size={11} fill="currentColor" aria-label="stars" />
      </span>
      <b>R{entry.rank}</b>
      {entry.isAwakened && entry.sigLevel > 0 && <span className="text-sky-300">S{entry.sigLevel}</span>}
      {entry.isAscended && <span className="text-amber-300">{entry.ascensionLevel ? `A${entry.ascensionLevel}` : "ASC"}</span>}
    </span>
  );
}

function Team({ fights, team, roster, conflicts, prefights, multipleGroups, teamLimit, onRemoveExtra, children }: BriefingProps) {
  return (
    <aside className={styles.sidebar}>
      <section>
        <h2 className={styles.heading}>
          <UsersRound size={19} />Your team
          {teamLimit && team.length > teamLimit && <span className={styles.warning}>Over limit · {team.length}/{teamLimit}</span>}
        </h2>
        {!team.length && <p className={styles.muted}>No champions assigned yet.</p>}
        <ul className={styles.team} aria-label="Assigned champions">
          {team.map(member => {
            const entry = bestRosterEntry(roster, member.id);
            const { extraId } = member;
            const attacks = fights.filter(f => f.attacker?.id === member.id);
            const nodes = attacks.map(f => multipleGroups ? `BG${f.battlegroup} · ${f.node}` : f.node).join(", ");
            return (
              <li key={member.id}>
                <Portrait champion={member} size={48} />
                <div className={styles.identity}>
                  <Name champion={member} />
                  {entry && <Rank entry={entry} />}
                  <div className={styles.roles}>
                    {attacks.length > 0 && <span>Attack · {nodes}</span>}
                    {member.roles.has("prefight") && <span className="text-amber-300">Prefight</span>}
                    {member.roles.has("extra") && <span className="text-pink-300">Extra</span>}
                  </div>
                  {conflicts.some(c => c.id === member.id) && (
                    <span className={styles.warning}><ShieldAlert size={14} />Also assigned on defense</span>
                  )}
                </div>
                {onRemoveExtra && extraId && (
                  <button type="button" className={styles.remove} onClick={() => onRemoveExtra(extraId)}
                    aria-label={`Remove ${member.name} as extra`}><X size={16} /></button>
                )}
              </li>
            );
          })}
        </ul>
        {children}
      </section>
      {prefights.length > 0 && (
        <section>
          <h2 className={styles.heading}><Zap size={18} className="text-amber-300" />Prefights to place</h2>
          <div className={styles.tasks}>
            {prefights.map(p => (
              <div className={styles.task} key={`${p.battlegroup}-${p.node}-${p.champion.id}`}>
                <b>{multipleGroups && `BG ${p.battlegroup} · `}Node {p.node}</b>
                <span><strong>{p.champion.name}</strong> for {p.target ?? "unassigned player"}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}

function VideoLinks({ clips }: { clips: MatchVideo[] }) {
  const links = clips.map(v => (
    <a key={v.id} href={warVideoHref(v.id, v.fightId)} target="_blank" rel="noopener noreferrer">
      <b><Play size={12} fill="currentColor" />Watch fight</b>
      <span>{v.attempt && <strong>{v.attempt} · </strong>}{v.player && <strong>{v.player} · </strong>}S{v.season} · {v.warNumber ? `War ${v.warNumber}` : "Offseason"}</span>
    </a>
  ));
  return (
    <div className={styles.videos}>
      <span className="sr-only">Matchup videos</span>
      {links.slice(0, 2)}
      {links.length > 2 && <details><summary>More ({links.length - 2})</summary>{links.slice(2)}</details>}
    </div>
  );
}

export function FightMatchup({ attacker, defender, children, heading }: Pick<Fight, "attacker" | "defender"> & { children?: ReactNode; heading?: ReactNode }) {
  return (
    <div className={heading ? `${styles.matchup} ${styles.withHeading}` : styles.matchup}>
      <div className={styles.pair} aria-hidden="true">
        <Portrait champion={attacker} size={48} /><b>VS</b><Portrait champion={defender} size={48} />
      </div>
      {heading}
      <div className={styles.names}>
        <Name champion={attacker} fallback="Attacker pending" />
        <span>vs</span>
        <Name champion={defender} fallback="Defender pending" />
      </div>
      {children}
    </div>
  );
}

function FightCard({ fight, videos, selectedId, planner, masteryCheck }: Pick<BriefingProps, "videos" | "selectedId" | "planner" | "masteryCheck"> & { fight: Fight }) {
  const clips = typeof videos === "string" ? [] : videos.get(fight.id) ?? [];
  const selected = selectedId === fight.id;
  const modifiers = [...new Map(fight.modifiers.map(mod => [mod.id, mod])).values()];
  return (
    <article id={planner ? undefined : `fight-${fight.id}`} className={styles.fight} aria-current={selected || undefined}>
      {selected && <span id="matchup" className={styles.anchor} />}
      <h4 className={styles.node}><span className="sr-only">Node </span>{fight.node}</h4>
      <FightMatchup attacker={fight.attacker} defender={fight.defender}>
        {modifiers.length > 0 && (
          <div className={styles.modifiers}>
            {modifiers.map(mod => (
              <Popover key={mod.id}>
                <PopoverTrigger className={styles.modifier}>{mod.name}</PopoverTrigger>
                <PopoverContent side="top" collisionPadding={14} className="z-[120] w-80 max-w-[90vw] rounded-xl border-slate-700 bg-slate-950 text-sm text-slate-100">
                  <strong>{mod.name}</strong>
                  <p className="mt-2 max-h-52 overflow-y-auto whitespace-pre-wrap text-slate-300">{mod.description}</p>
                </PopoverContent>
              </Popover>
            ))}
          </div>
        )}
      </FightMatchup>
      {fight.prefights.map((p, index) => (
        <p key={index} className={styles.support}><Zap size={15} /><span>Prefight · <b>{p.name}</b> · {p.provider ?? "Unassigned"}</span></p>
      ))}
      <FightMasteries rules={fight.masteryRequirements} check={masteryCheck} />
      {fight.notes && <div className={styles.note}><StickyNote size={15} aria-label="Planner note" /><p>{fight.notes}</p></div>}
      {clips.length > 0 && <VideoLinks clips={clips} />}
    </article>
  );
}

export function WarBriefing(props: BriefingProps) {
  const { fights, planner, selectedId, multipleGroups, videos } = props;
  const routes = new Map<string, Fight[]>();
  for (const fight of fights) {
    const label = multipleGroups ? `BG ${fight.battlegroup} · ${fight.route}` : fight.route;
    const group = routes.get(label);
    if (group) group.push(fight);
    else routes.set(label, [fight]);
  }
  return (
    <div className={styles.layout}>
      <Team {...props} />
      <section className={styles.fights}>
        <MasteryAdvice check={props.masteryCheck} personal={!planner} />
        <div className={styles.fightHeader}>
          <h2 className={styles.heading}><Swords size={18} />{planner ? "Attack assignments" : "My fights"} <span className={styles.count}>{fights.length}</span></h2>
          {!planner && fights.length > 1 && (
            <nav aria-label="Jump to node" className={styles.jump}>
              {fights.map(f => (
                <a key={f.id} href={`#fight-${f.id}`} aria-label={`Jump to ${multipleGroups ? `BG ${f.battlegroup}, ` : ""}node ${f.node}`}>
                  {multipleGroups && `BG${f.battlegroup} · `}{f.node}
                </a>
              ))}
            </nav>
          )}
        </div>
        {selectedId && !fights.some(f => f.id === selectedId) && <p role="status">That fight is no longer assigned to you.</p>}
        {!fights.length && <p className={styles.muted}>No attacks assigned yet.</p>}
        {videos === "error" && <p role="status" className={styles.muted}>Videos unavailable right now.</p>}
        {Array.from(routes, ([label, group]) => (
          <section key={label} className={styles.route}>
            <h3><Route size={15} aria-hidden="true" />{label}</h3>
            {group.map(f => <FightCard key={f.id} fight={f} videos={videos} planner={planner} selectedId={selectedId} masteryCheck={props.masteryCheck} />)}
          </section>
        ))}
      </section>
    </div>
  );
}
